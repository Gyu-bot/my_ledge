"""Full counts for stored cleanup work, without loading candidate lists."""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import BigInteger, and_, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset_snapshot import AssetSnapshot
from app.models.installment_completion_review import completed_installment_ids
from app.models.loan import Loan
from app.models.loan_account import LoanAccount
from app.models.nature_axes import RecurringCommitment, TransactionNatureOverride
from app.schemas.hygiene_summary import (
    HygieneItem,
    ReadHygieneSummaryData,
    ReadHygieneSummaryResponse,
)
from app.schemas.read_surface import (
    STATUS_LABELS,
    STATUS_REASON_LABELS,
    ReadBasis,
    ReadStatus,
    ReadStatusReason,
)
from app.services.assets_service import (
    KNOWN_LIQUIDITY_TIERS,
    REPAYMENT_METHOD_BY_LOAN_KIND,
    latest_asset_side_snapshot_date,
)
from app.services.metric_views import (
    EXPENSE,
    FLOW_LINES_VIEW,
    METRIC_CURRENCY,
    METRIC_TRANSACTIONS_VIEW,
    TRANSFER_PURPOSE_VIEW,
)
from app.services.metrics_service import load_as_of
from app.services.read_surface_service import read_as_of


async def _expense_issues(
    db_session: AsyncSession, as_of: date | None
) -> list[HygieneItem]:
    lines = FLOW_LINES_VIEW
    line_amount = cast(lines.c.amount, BigInteger)
    undecided = lines.c.adjustability == "undecided"
    # Same category and settlement attribution as the data-status screen.
    uncategorized = func.coalesce(lines.c.effective_category_major, "").in_(
        ("", "미분류")
    )
    row = (
        await db_session.execute(
            select(
                func.count(lines.c.transaction_id.distinct())
                .filter(undecided)
                .label("undecided_count"),
                func.coalesce(func.sum(-line_amount).filter(undecided), 0).label(
                    "undecided_net"
                ),
                func.coalesce(
                    func.sum(func.abs(line_amount)).filter(undecided), 0
                ).label("undecided_gross"),
                func.count(lines.c.transaction_id.distinct())
                .filter(uncategorized)
                .label("uncategorized_count"),
                func.coalesce(func.sum(-line_amount).filter(uncategorized), 0).label(
                    "uncategorized_net"
                ),
            ).where(lines.c.type == EXPENSE)
        )
    ).one()
    return [
        HygieneItem(
            key="adjustability_undecided",
            label="조정 가능성 미정 지출",
            unit="transaction",
            unit_label="건",
            count=int(row.undecided_count),
            amount=int(row.undecided_net),
            gross_amount=int(row.undecided_gross),
            amount_basis="미정 지출 순액(지급 − 환불). gross_amount는 같은 줄의 절댓값 합.",
            as_of=as_of,
            route="/data/inbox",
            description="모든 기간의 유효 원화 지출 흐름 줄에서 조정 가능성이 미정인 거래를 중복 없이 센다.",
        ),
        HygieneItem(
            key="uncategorized_major",
            label="미분류 대분류",
            unit="transaction",
            unit_label="건",
            count=int(row.uncategorized_count),
            amount=int(row.uncategorized_net),
            amount_basis="대분류 미분류 지출 순액(지급 − 환불).",
            as_of=as_of,
            route="/data/transactions",
            description="자료 현황과 같은 유효 원화 지출 흐름 줄에서 사용자 값을 우선한 대분류가 비었거나 '미분류'인 거래를 중복 없이 센다.",
        ),
    ]


async def _installment_issue(
    db_session: AsyncSession, as_of: date | None
) -> HygieneItem:
    tx = METRIC_TRANSACTIONS_VIEW
    override = TransactionNatureOverride.__table__
    count, net = (
        await db_session.execute(
            select(
                func.count(),
                func.coalesce(func.sum(-cast(tx.c.amount, BigInteger)), 0),
            )
            .select_from(tx.join(override, override.c.transaction_id == tx.c.id))
            .where(
                tx.c.type == EXPENSE,
                func.upper(tx.c.currency) == METRIC_CURRENCY,
                tx.c.installment_plan_id.is_(None),
                override.c.installment_link_unconfirmed.is_(True),
                tx.c.id.not_in(completed_installment_ids()),
            )
        )
    ).one()
    return HygieneItem(
        key="installment_link_unconfirmed",
        label="할부 연결 미확인",
        unit="transaction",
        unit_label="건",
        count=int(count),
        amount=int(net),
        amount_basis="미확인 원거래의 지출 순액(지급 − 환불, 배분 줄 아님).",
        as_of=as_of,
        route="/data/installments?tab=links&linked=unlinked&unconfirmed_only=1",
        description="할부 연결 미확인 표시가 저장된 유효 원화 지출 중 계획에 연결되지 않고 종료 확인하지 않은 거래만 센다. 연결 추천 후보는 포함하지 않는다.",
    )


async def _recurring_issue(db_session: AsyncSession) -> HygieneItem:
    commitment = RecurringCommitment
    count, updated_at = (
        await db_session.execute(
            select(
                func.count().filter(
                    commitment.origin == "migration",
                    commitment.attributes_confirmed_at.is_(None),
                ),
                func.max(commitment.updated_at),
            ).select_from(commitment)
        )
    ).one()
    return HygieneItem(
        key="recurring_confirmation_pending",
        label="이행 정기 결제 확인 대기 (종료 포함)",
        unit="commitment",
        unit_label="개",
        count=int(count),
        as_of=updated_at.date() if updated_at else None,
        route="/data/nature?tab=recurring&confirmation=pending",
        description="이행으로 만들어졌고 사람이 속성을 확인한 기록이 없는 정기 지급 묶음 수. 종료된 묶음도 포함하며 기준일은 묶음 목록의 마지막 변경일이다.",
    )


async def _transfer_issue(db_session: AsyncSession, as_of: date | None) -> HygieneItem:
    transfers = TRANSFER_PURPOSE_VIEW
    count, activity = (
        await db_session.execute(
            select(
                func.count(),
                func.coalesce(
                    func.sum(func.abs(cast(transfers.c.amount, BigInteger))), 0
                ),
            )
            .select_from(transfers)
            .where(
                func.upper(transfers.c.currency) == METRIC_CURRENCY,
                transfers.c.purpose == "undecided",
            )
        )
    ).one()
    return HygieneItem(
        key="transfer_purpose_undecided",
        label="이체 목적 미정",
        unit="transaction",
        unit_label="건",
        count=int(count),
        amount=int(activity),
        amount_basis="목적 미정 이체 활동액(각 이체의 절댓값 합, 순액 아님).",
        as_of=as_of,
        route="/data/transfers?undecided=1",
        description="이체 목적 화면과 같은 유효 원화 이체 중 거래별 값과 등록된 규칙이 모두 적용되지 않은 거래를 센다.",
    )


def _whole_won(amount: Decimal) -> int:
    return int(amount.quantize(Decimal(1), rounding=ROUND_HALF_UP))


async def _loan_issue(db_session: AsyncSession, as_of: date | None) -> HygieneItem:
    count = 0
    balance = None
    if as_of is not None:
        # Loan Accounts treats only visible loans in the latest snapshot
        # which have not passed maturity as active. A zero payment is a value.
        method_missing = and_(
            func.coalesce(Loan.repayment_method, "").in_(("", "unknown")),
            or_(
                Loan.repayment_method_source == "manual",
                func.coalesce(LoanAccount.loan_kind, "").not_in(
                    tuple(REPAYMENT_METHOD_BY_LOAN_KIND)
                ),
            ),
        )
        count, balance = (
            await db_session.execute(
                select(func.count(), func.sum(Loan.balance))
                .select_from(Loan)
                .outerjoin(
                    LoanAccount,
                    and_(
                        LoanAccount.lender == Loan.lender,
                        LoanAccount.product_name == Loan.product_name,
                    ),
                )
                .where(
                    Loan.snapshot_date == as_of,
                    LoanAccount.is_hidden.is_not(True),
                    or_(Loan.maturity_date.is_(None), Loan.maturity_date >= as_of),
                    or_(Loan.monthly_payment.is_(None), method_missing),
                )
            )
        ).one()
    return HygieneItem(
        key="loan_repayment_metadata_missing",
        label="월 상환액/방식이 빈 활성 대출",
        unit="loan",
        unit_label="개",
        count=int(count),
        amount=_whole_won(balance) if balance is not None else None,
        amount_basis="대상 대출의 기록된 잔액 합(원 단위 반올림, 잔액 기록이 없으면 null). 월 상환액이 아니다.",
        as_of=as_of,
        route="/data/loans",
        description="최신 대출 스냅샷에 있고 숨김/만기 경과가 아닌 계좌 중 월 상환액이 없거나 대출 성격을 반영한 상환 방식이 비어 있거나 미정인 계좌를 센다.",
    )


async def _asset_issue(db_session: AsyncSession) -> HygieneItem:
    as_of = await latest_asset_side_snapshot_date(db_session)
    count = 0
    amount = None
    if as_of is not None:
        count, amount = (
            await db_session.execute(
                select(func.count(), func.sum(AssetSnapshot.amount)).where(
                    AssetSnapshot.side == "asset",
                    AssetSnapshot.snapshot_date == as_of,
                    # Every supported tier resolves automatic cash status.
                    # Name-based decisions still need a liquidity tier.
                    func.coalesce(AssetSnapshot.liquidity_tier, "").not_in(
                        KNOWN_LIQUIDITY_TIERS
                    ),
                )
            )
        ).one()
    return HygieneItem(
        key="asset_liquidity_metadata_missing",
        label="유동성 등급 미지정 자산",
        unit="asset",
        unit_label="개",
        count=int(count),
        amount=_whole_won(amount) if amount is not None else None,
        amount_basis="대상 자산의 최신 스냅샷 기록 금액 합(원 단위 반올림, 대상 없으면 null).",
        as_of=as_of,
        route="/data/assets",
        description="최신 자산 스냅샷에서 유동성 등급이 없거나 인식되지 않는 자산을 센다. 등급이 있으면 현금성을 자동으로 판단할 수 있다.",
    )


async def read_hygiene_summary(db_session: AsyncSession) -> ReadHygieneSummaryResponse:
    as_of = await load_as_of(db_session)
    transaction_as_of = as_of.transaction_as_of
    items = [
        *await _expense_issues(db_session, transaction_as_of),
        await _installment_issue(db_session, transaction_as_of),
        await _recurring_issue(db_session),
        await _transfer_issue(db_session, transaction_as_of),
        await _loan_issue(db_session, as_of.snapshot_as_of.loans),
        await _asset_issue(db_session),
    ]
    has_evidence = any(item.as_of is not None for item in items)
    status: ReadStatus = "ok" if has_evidence else "not_imported"
    return ReadHygieneSummaryResponse(
        surface="hygiene_summary",
        surface_label="정리할 항목",
        questions=["Q6"],
        status=status,
        status_label=STATUS_LABELS[status],
        status_reasons=[]
        if has_evidence
        else [
            ReadStatusReason(
                code="no_transactions_imported",
                label=STATUS_REASON_LABELS["no_transactions_imported"],
                detail="거래, 정기 지급 설정, 대출과 자산 스냅샷 기록이 없다.",
            )
        ],
        as_of=read_as_of(as_of),
        basis=ReadBasis(
            definition="hygiene_summary.v1",
            scope="가져온 전체 거래와 정기 지급 설정, 종류별 최신 스냅샷",
            rules={
                "count": "항목별 대상과 단위를 따로 센다. 대상이 겹칠 수 있으므로 총계나 점수로 합하지 않는다.",
                "zero_and_missing": "0건은 해당 조건의 기록이 없다는 뜻이다. 기준일이 null이면 참조할 기록이 없다는 뜻이다.",
                "evidence": "저장된 기록만 요약한다. 분류값을 추정해 기록하거나 연결 후보를 탐색하지 않는다.",
            },
        ),
        data=ReadHygieneSummaryData(items=items),
    )
