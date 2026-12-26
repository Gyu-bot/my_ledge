"""Read side of the metric view layer (T054).

Every aggregate here is a SQL aggregate over ``vw_metric_flow_lines`` or the
monthly views built on it. Python only shapes rows and derives ratios from the
SQL totals; it never re-sums transaction amounts.
"""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from typing import get_args

from fastapi import HTTPException, status
from sqlalchemy import and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.sql.selectable import FromClause

from app.schemas.metrics import (
    ExcludedCurrencyItem,
    MetricAsOf,
    MetricContract,
    MetricDataStatusResponse,
    MetricInclusion,
    MonthlyFlowMonth,
    MonthlyFlowResponse,
    MonthlyFlowRow,
    OneOffMode,
    SnapshotAsOf,
    SpendCubeDimension,
    SpendCubeResponse,
    SpendCubeRow,
    SpendScope,
    TransferFlowRow,
)
from app.services.metric_views import (
    AS_OF_VIEW,
    EXCLUDED_CURRENCY_VIEW,
    EXPENSE,
    FLOW_DEFINITION,
    FLOW_LINES_VIEW,
    LOAN_PRINCIPAL_SUMMARY_COLUMNS,
    MONTHLY_FLOW_SUMMARY_VIEW,
    MONTHLY_FLOW_VIEW,
    ONE_OFF_SUMMARY_COLUMNS,
    SPEND_CUBE_DEFINITION,
)

FLOW_LINES_BASIS = "vw_metric_flow_lines"
PURCHASE_NET_DEFINITION = "purchase_net.v1"

SIGN_CONVENTION = (
    "income_total·transfer_net are received-positive; spend totals "
    "(total_outflow, committed_*, ad_hoc_*, undecided_total) are paid-positive "
    "and refunds reduce them; signed_amount/signed_total keep the source sign "
    "(수입 +, 지출 −, 환불 +)."
)
REFUND_RULE = (
    "Refunds (positive 지출) stay in the month they were posted and net against "
    "spend there. A confirmed settlement allocation only moves the classification "
    "(category, merchant, payment form, adjustability) of the allocated part to "
    "the original purchase; the unallocated remainder keeps the refund's own "
    "classification. Closed months never change when a later refund is linked."
)
TRANSFER_RULE = (
    "이체 is excluded from income and spend; it appears only as transfer_net "
    "(signed) and transfer_activity_total (gross). T061: transfer_net is split "
    "by the human-set purpose (investment, savings, internal_move, card_payment, "
    "loan_principal, undecided); "
    "legs are summed with their sign, so both legs of a move between ledger "
    "accounts net out inside internal_move. T106: loan_principal also reports "
    "sent and received leg totals and a display amount (the larger of the two), "
    "so a repayment with both legs marked is shown once, never as 0 or twice."
)
LOAN_RULE = (
    "Loan-linked 지출 is committed_loan (full 원리금, no principal/interest split) "
    "and is included in total_outflow; living_spend = total_outflow − "
    "committed_loan_total."
)
PERIOD_RULE = (
    "Each line is attributed to the calendar month (YYYY-MM) of its posting date."
)


def flow_inclusion(basis_view: str = FLOW_LINES_BASIS) -> MetricInclusion:
    return MetricInclusion(
        basis_view=basis_view,
        sign_convention=SIGN_CONVENTION,
        refunds=REFUND_RULE,
        transfers=TRANSFER_RULE,
        loans=LOAN_RULE,
        period_attribution=PERIOD_RULE,
    )


def purchase_net_inclusion() -> MetricInclusion:
    return MetricInclusion(
        basis_view="vw_metric_transactions.purchase_net_amount",
        sign_convention="purchase_net_amount keeps the source sign.",
        refunds=(
            "Confirmed settlement allocations net into the original purchase "
            "regardless of the refund's posting date (purchase economics, not "
            "cashflow); an unallocated refund remainder stays on the refund row."
        ),
        transfers=TRANSFER_RULE,
        loans="Loan-linked rows are excluded by the consuming detector where stated.",
        period_attribution="Purchase rows keep their own posting date.",
    )


@dataclass(frozen=True)
class MetricContext:
    as_of: MetricAsOf
    non_krw_count: int


async def load_metric_context(db_session: AsyncSession) -> MetricContext:
    row = (await db_session.execute(select(AS_OF_VIEW))).mappings().one_or_none()
    if row is None:
        return MetricContext(MetricAsOf(), 0)
    as_of = MetricAsOf(
        transaction_as_of=_as_date(row["transaction_as_of"]),
        first_transaction_date=_as_date(row["first_transaction_date"]),
        last_closed_period=row["last_closed_period"],
        in_progress_period=row["in_progress_period"],
        snapshot_as_of=SnapshotAsOf(
            assets=_as_date(row["asset_snapshot_as_of"]),
            loans=_as_date(row["loan_snapshot_as_of"]),
            investments=_as_date(row["investment_snapshot_as_of"]),
            insurance=_as_date(row["insurance_snapshot_as_of"]),
            profile=_as_date(row["profile_snapshot_as_of"]),
        ),
    )
    return MetricContext(as_of, int(row["non_krw_transaction_count"] or 0))


async def load_as_of(db_session: AsyncSession) -> MetricAsOf:
    return (await load_metric_context(db_session)).as_of


async def load_non_krw_count(db_session: AsyncSession) -> int:
    value = await db_session.scalar(select(AS_OF_VIEW.c.non_krw_transaction_count))
    return int(value or 0)


def month_status(period: str, as_of: MetricAsOf) -> str:
    if as_of.last_closed_period is not None and period <= as_of.last_closed_period:
        return "closed"
    return "in_progress"


def month_data_coverage(
    period: str,
    *,
    first_transaction_date: date | None,
    transaction_as_of: date | None,
    has_transactions: bool,
) -> tuple[str, list[str]]:
    """Data coverage of one month (``MONTH_DATA_COVERAGE_RULE``)."""
    if first_transaction_date is None or transaction_as_of is None:
        return "outside_data", []
    first_period = first_transaction_date.strftime("%Y-%m")
    last_period = transaction_as_of.strftime("%Y-%m")
    if not first_period <= period <= last_period:
        return "outside_data", []
    if not has_transactions:
        return "no_transactions_observed", []
    reasons: list[str] = []
    if period == first_period and first_transaction_date.day != 1:
        reasons.append("first_month_starts_mid_month")
    if period == last_period and transaction_as_of != _period_end(period):
        reasons.append("data_ends_before_month_end")
    return ("partial" if reasons else "full"), reasons


def ratio(numerator: int, denominator: int) -> float | None:
    if denominator <= 0:
        return None
    return round(numerator / denominator, 4)


def line_date_filters(
    *, start_date: date | None, end_date: date | None
) -> list[ColumnElement[bool]]:
    lines = FLOW_LINES_VIEW
    filters: list[ColumnElement[bool]] = []
    if start_date is not None:
        filters.append(lines.c.date >= start_date)
    if end_date is not None:
        filters.append(lines.c.date <= end_date)
    return filters


def period_filters(
    period: ColumnElement, start: str | None, end: str | None
) -> list[ColumnElement[bool]]:
    conditions: list[ColumnElement[bool]] = []
    if start is not None:
        conditions.append(period >= start)
    if end is not None:
        conditions.append(period <= end)
    return conditions


async def load_undecided_totals(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
    extra_filters: list[ColumnElement[bool]] | None = None,
) -> tuple[int, int]:
    """(adjustability_undecided_total, total_outflow) for spend in scope."""
    lines = FLOW_LINES_VIEW
    filters = [
        lines.c.type == EXPENSE,
        *line_date_filters(start_date=start_date, end_date=end_date),
        *(extra_filters or []),
    ]
    row = (
        await db_session.execute(
            select(
                func.coalesce(
                    func.sum(
                        case(
                            (lines.c.adjustability == "undecided", -lines.c.amount),
                            else_=0,
                        )
                    ),
                    0,
                ).label("undecided"),
                func.coalesce(func.sum(-lines.c.amount), 0).label("outflow"),
            ).where(and_(*filters))
        )
    ).one()
    return int(row.undecided or 0), int(row.outflow or 0)


async def build_flow_contract(
    db_session: AsyncSession,
    *,
    definition: str,
    scope: str,
    start_date: date | None,
    end_date: date | None,
    field_scopes: dict[str, str] | None = None,
    include_undecided: bool = True,
    context: MetricContext | None = None,
    extra_filters: list[ColumnElement[bool]] | None = None,
) -> MetricContract:
    if context is None:
        context = await load_metric_context(db_session)
    undecided_total: int | None = None
    share: float | None = None
    if include_undecided:
        undecided_total, outflow = await load_undecided_totals(
            db_session,
            start_date=start_date,
            end_date=end_date,
            extra_filters=extra_filters,
        )
        share = ratio(undecided_total, outflow)
    return MetricContract(
        definition=definition,
        scope=scope,
        inclusion=flow_inclusion(),
        as_of=context.as_of,
        adjustability_undecided_total=undecided_total,
        adjustability_undecided_share=share,
        non_krw_transaction_count=context.non_krw_count,
        field_scopes=field_scopes or {},
    )


async def build_purchase_net_contract(
    db_session: AsyncSession, *, definition: str, scope: str
) -> MetricContract:
    context = await load_metric_context(db_session)
    return MetricContract(
        definition=definition,
        scope=scope,
        inclusion=purchase_net_inclusion(),
        as_of=context.as_of,
        non_krw_transaction_count=context.non_krw_count,
    )


async def get_monthly_flow(
    db_session: AsyncSession,
    *,
    start_period: str | None,
    end_period: str | None,
) -> MonthlyFlowResponse:
    summary = MONTHLY_FLOW_SUMMARY_VIEW
    query = select(summary).order_by(summary.c.period.asc())
    flow = MONTHLY_FLOW_VIEW
    rows_query = select(flow).order_by(flow.c.period.asc(), flow.c.flow_row.asc())
    if start_period is not None:
        query = query.where(summary.c.period >= start_period)
        rows_query = rows_query.where(flow.c.period >= start_period)
    if end_period is not None:
        query = query.where(summary.c.period <= end_period)
        rows_query = rows_query.where(flow.c.period <= end_period)
    rows_by_period: dict[str, list[MonthlyFlowRow]] = defaultdict(list)
    for row in (await db_session.execute(rows_query)).mappings():
        rows_by_period[row["period"]].append(
            MonthlyFlowRow(
                section=row["flow_section"],
                row=row["flow_row"],
                amount=int(row["amount"]),
                signed_amount=int(row["signed_amount"]),
                transaction_count=int(row["transaction_count"]),
            )
        )
    lines = FLOW_LINES_VIEW
    source_totals = defaultdict(dict)
    for row in await db_session.execute(
        select(
            lines.c.period,
            lines.c.adjustability_source,
            func.sum(-lines.c.amount).label("amount"),
        )
        .where(
            lines.c.type == EXPENSE,
            *period_filters(lines.c.period, start_period, end_period),
        )
        .group_by(lines.c.period, lines.c.adjustability_source)
        .order_by(lines.c.period, lines.c.adjustability_source)
    ):
        source_totals[row.period][row.adjustability_source] = int(row.amount)
    items = []
    for row in (await db_session.execute(query)).mappings():
        values = {key: int(row[key]) for key in _MONTH_INT_FIELDS}
        is_closed = row["month_status"] == "closed"
        items.append(
            MonthlyFlowMonth(
                period=row["period"],
                month_status=row["month_status"],
                **values,
                adjustability_undecided_share=ratio(
                    values["adjustability_undecided_total"], values["total_outflow"]
                ),
                adjustability_source_totals=source_totals[row["period"]],
                residual_rate=(
                    ratio(values["residual"], values["income_total"])
                    if is_closed
                    else None
                ),
                rows=rows_by_period[row["period"]],
                transfer_undecided_share=ratio(
                    values["transfer_undecided_activity_total"],
                    values["transfer_activity_total"],
                ),
                transfer_rows=transfer_rows(values),
            )
        )
    start_date = _period_start(start_period) if start_period else None
    end_date = _period_end(end_period) if end_period else None
    contract = await build_flow_contract(
        db_session,
        definition=FLOW_DEFINITION,
        scope=(
            "월 흐름표: 유효 거래(삭제·병합·대체 제외, KRW) 전체를 수입 / 약정 지급 / "
            "수시 지출 / 미정 / 이체 줄에 정확히 한 번씩 배정한 월별 합계"
        ),
        start_date=start_date,
        end_date=end_date,
        field_scopes=FLOW_FIELD_SCOPES,
    )
    return MonthlyFlowResponse(contract=contract, items=items)


FLOW_FIELD_SCOPES = {
    "income_total": "수입. 정기/비정기/이자·소액 구분 근거가 아직 없어 income_undetermined 한 줄",
    "total_outflow": "총지급 = 약정 지급 + 수시 지출 + 미정 (환불 차감, 대출 포함)",
    "living_spend": "생활 지출 = total_outflow − committed_loan_total (대출 제외)",
    "adjustability_source_totals": "출처별 게시월 순지출(원). 합은 total_outflow와 같고 지출 줄이 없으면 키가 없다.",
    "one_off_total": "총지급 중 일회성. 유효 일회성 줄의 게시월 순지출",
    "ongoing_outflow": "경상 지급 = total_outflow − one_off_total",
    "ongoing_living_spend": "경상 생활 지출 = living_spend − one_off_total",
    "committed_total": (
        "약정 지급 = 대출 연결 + 할부 연결 + 사람이 등록한 정기 지급 묶음"
        "(recurring_commitments)에 속한 지출 (T056, vw_transaction_nature)"
    ),
    "undecided_total": (
        "미정 = 조정 가능성이 정해지지 않은 수시 지출. 조정 가능성 우선순위: "
        "거래 > 약정 > 카테고리 기본값, 대출·할부는 보호 고정 (T056)"
    ),
    "adjustable_spend": "조정 가능 지출 = 조정 가능성 adjustable 지출 합 (수시 + 약정)",
    "residual": "잔여 = income_total − total_outflow",
    "residual_rate": "현금 잔여율 = residual ÷ income_total, 마감월만",
    "transfer_card_payment_net": "이미 지출로 센 카드결제대금 순액. 잔여의 행방에서 제외",
    "transfer_loan_principal_net": (
        "대출 원금 상환으로 정한 이체의 부호 있는 순액. 이체 순액의 한 부분이며 "
        "두 다리가 모두 지정되면 0이 된다"
    ),
    "transfer_loan_principal_amount": (
        "잔여의 행방 중 대출 원금 상환 = max(보낸 다리 합, 받은 다리 합). 다리를 짝짓지 "
        "않는다. 의무 원리금·이자는 약정 지급에 그대로 있다. 대출 잔액 감소와 같다고 "
        "단정하지 않으며 순자산 대조 항목에 더하지 않는다"
    ),
    "transfer_net": "이체 순액 전체 (목적별 나눔은 transfer_rows)",
    "transfer_rows": (
        "투자·저축 이체 / 그 밖의 계좌 간 이동 / 카드결제대금 / 대출 원금 상환 / 목적 미정 이체. "
        "목적은 사람이 정한다(거래 > 거래처 규칙 > 카테고리 규칙). 합 = transfer_net"
    ),
}


def transfer_rows(values: dict[str, int]) -> list[TransferFlowRow]:
    """Signed transfer rows from the summary columns (no re-aggregation)."""
    return [
        TransferFlowRow(
            row="transfer_investment_savings",
            label="투자·저축 이체",
            signed_amount=values["transfer_investment_savings_net"],
        ),
        TransferFlowRow(
            row="transfer_internal_move",
            label="그 밖의 계좌 간 이동",
            signed_amount=values["transfer_internal_move_net"],
        ),
        TransferFlowRow(
            row="transfer_card_payment",
            label="카드결제대금",
            signed_amount=values["transfer_card_payment_net"],
        ),
        TransferFlowRow(
            row="transfer_loan_principal",
            label="대출 원금 상환",
            signed_amount=values["transfer_loan_principal_net"],
            display_amount=values["transfer_loan_principal_amount"],
        ),
        TransferFlowRow(
            row="transfer_undecided",
            label="목적 미정 이체",
            signed_amount=values["transfer_undecided_net"],
        ),
    ]


_MONTH_INT_FIELDS = (
    "income_total",
    "committed_loan_total",
    "committed_installment_total",
    "committed_recurring_total",
    "committed_total",
    "ad_hoc_protected_total",
    "ad_hoc_adjustable_total",
    "undecided_total",
    "total_outflow",
    "living_spend",
    "adjustable_spend",
    "protected_spend",
    "adjustability_undecided_total",
    "residual",
    "transfer_net",
    "transfer_activity_total",
    "other_type_total",
    "refund_total",
    "signed_total",
    "transaction_count",
    "transfer_investment_net",
    "transfer_savings_net",
    "transfer_investment_savings_net",
    "transfer_internal_move_net",
    "transfer_card_payment_net",
    "transfer_undecided_net",
    "transfer_undecided_activity_total",
    *ONE_OFF_SUMMARY_COLUMNS,
    *LOAN_PRINCIPAL_SUMMARY_COLUMNS,
)


def _spend_cube_dimension(name: str) -> ColumnElement:
    column = FLOW_LINES_VIEW.c[name]
    if name in {"effective_category_major", "effective_category_minor"}:
        return func.coalesce(column, "").label(name)
    return column


def uncategorized_expense_line(lines: FromClause) -> ColumnElement[bool]:
    """Checklist, ledger and data status use the same attributed KRW line."""
    return and_(
        lines.c.type == EXPENSE,
        func.coalesce(lines.c.effective_category_major, "").in_(("", "미분류")),
    )


def spend_flow_conditions(
    lines: FromClause,
    *,
    one_off: OneOffMode = "include",
    spend_scope: SpendScope = "total",
) -> list[ColumnElement[bool]]:
    """Select the basis on attributed flow lines, before any aggregation."""
    conditions: list[ColumnElement[bool]] = []
    if one_off == "exclude":
        conditions.append(lines.c.one_off_event_id.is_(None))
    elif one_off == "only":
        conditions.append(lines.c.one_off_event_id.is_not(None))
    if spend_scope == "living":
        # The same bucket deducted by loan_repayment_total in monthly flow.
        conditions.append(lines.c.flow_row != "committed_loan")
    return conditions


SPEND_SCOPE_LABELS = {"total": "총지급(대출 포함)", "living": "생활지출(대출 제외)"}
ONE_OFF_MODE_LABELS = {
    "include": "일회성 포함",
    "exclude": "일회성 제외",
    "only": "일회성만",
}


def spend_cube_line_conditions(
    *,
    start_period: str | None,
    end_period: str | None,
    filters: dict[str, str],
    one_off: OneOffMode = "include",
    spend_scope: SpendScope = "total",
) -> list[ColumnElement[bool]]:
    return [
        *period_filters(FLOW_LINES_VIEW.c.period, start_period, end_period),
        *(_spend_cube_dimension(name) == value for name, value in filters.items()),
        *spend_flow_conditions(
            FLOW_LINES_VIEW, one_off=one_off, spend_scope=spend_scope
        ),
    ]


async def get_spend_cube(
    db_session: AsyncSession,
    *,
    start_period: str | None,
    end_period: str | None,
    group_by: list[str],
    filters: dict[str, str],
    limit: int | None,
    one_off: OneOffMode = "include",
    spend_scope: SpendScope = "total",
) -> SpendCubeResponse:
    lines = FLOW_LINES_VIEW
    unknown = [name for name in group_by if name not in get_args(SpendCubeDimension)]
    if unknown:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Unknown spend cube dimension: {', '.join(unknown)}",
        )
    dimensions = [_spend_cube_dimension(name) for name in dict.fromkeys(group_by)]
    conditions = spend_cube_line_conditions(
        start_period=start_period,
        end_period=end_period,
        filters=filters,
        one_off=one_off,
        spend_scope=spend_scope,
    )
    amount = func.coalesce(func.sum(-lines.c.amount), 0)
    # A refund can be split across several buckets. Count its transaction ID
    # only after filtering and applying the requested group dimensions.
    query = (
        select(
            *dimensions,
            amount.label("amount"),
            func.coalesce(
                func.sum(case((lines.c.amount < 0, -lines.c.amount), else_=0)), 0
            ).label("charge_total"),
            func.coalesce(
                func.sum(case((lines.c.amount > 0, lines.c.amount), else_=0)), 0
            ).label("refund_total"),
            func.count(lines.c.transaction_id.distinct()).label("transaction_count"),
        )
        .where(lines.c.type == EXPENSE, *conditions)
        .group_by(*dimensions)
        .order_by(amount.desc(), *dimensions)
        .limit(limit)
    )
    rows = [
        SpendCubeRow(
            **{name: row[name] for name in group_by},
            amount=int(row["amount"]),
            charge_total=int(row["charge_total"]),
            refund_total=int(row["refund_total"]),
            transaction_count=int(row["transaction_count"]),
        )
        for row in (await db_session.execute(query)).mappings()
    ]
    undecided_total, total_amount = await load_undecided_totals(
        db_session, start_date=None, end_date=None, extra_filters=conditions
    )
    context = await load_metric_context(db_session)
    total_group_count = await count_spend_cube_groups(
        db_session,
        start_period=start_period,
        end_period=end_period,
        group_by=group_by,
        filters=filters,
        one_off=one_off,
        spend_scope=spend_scope,
    )
    return SpendCubeResponse(
        contract=MetricContract(
            definition=SPEND_CUBE_DEFINITION,
            scope=(
                "지출 큐브: 유효 KRW 지출을 월 × 카테고리 × 거래처 × 지급 형태 × "
                f"조정 가능성으로 나눈 순지출(환불 차감). "
                f"{SPEND_SCOPE_LABELS[spend_scope]}, {ONE_OFF_MODE_LABELS[one_off]}."
            ),
            inclusion=flow_inclusion(),
            as_of=context.as_of,
            adjustability_undecided_total=undecided_total,
            adjustability_undecided_share=ratio(undecided_total, total_amount),
            non_krw_transaction_count=context.non_krw_count,
            field_scopes={
                "rows[].transaction_count": "필터와 그룹을 적용한 뒤 각 그룹의 고유 거래 ID 수",
                "rows[].effective_category_minor": "소분류가 null이거나 비어 있으면 빈 문자열로 함께 집계",
            },
        ),
        group_by=[
            dimension for dimension in dict.fromkeys(group_by)
        ],  # validated against SpendCubeDimension by the response model
        total_amount=total_amount,
        total_group_count=total_group_count,
        one_off=one_off,
        spend_scope=spend_scope,
        rows=rows,
    )


async def count_spend_cube_groups(
    db_session: AsyncSession,
    *,
    start_period: str | None,
    end_period: str | None,
    group_by: list[str],
    filters: dict[str, str],
    one_off: OneOffMode = "include",
    spend_scope: SpendScope = "total",
) -> int:
    """Number of spend-cube groups before any limit (same scope as the cube)."""
    lines = FLOW_LINES_VIEW
    dimensions = [_spend_cube_dimension(name) for name in dict.fromkeys(group_by)]
    conditions = spend_cube_line_conditions(
        start_period=start_period,
        end_period=end_period,
        filters=filters,
        one_off=one_off,
        spend_scope=spend_scope,
    )
    groups = (
        select(*dimensions)
        .where(lines.c.type == EXPENSE, *conditions)
        .group_by(*dimensions)
        .subquery("cube_groups")
    )
    return int(await db_session.scalar(select(func.count()).select_from(groups)) or 0)


async def get_metric_data_status(db_session: AsyncSession) -> MetricDataStatusResponse:
    as_of = await load_as_of(db_session)
    summary = MONTHLY_FLOW_SUMMARY_VIEW
    closed = [
        row.period
        for row in await db_session.execute(
            select(summary.c.period)
            .where(summary.c.month_status == "closed")
            .order_by(summary.c.period.asc())
        )
    ]
    undecided, outflow = await load_undecided_totals(
        db_session, start_date=None, end_date=None
    )
    excluded = EXCLUDED_CURRENCY_VIEW
    excluded_rows = [
        ExcludedCurrencyItem(
            period=row["period"],
            currency=row["currency"],
            type=row["type"],
            signed_amount=int(row["signed_amount"]),
            transaction_count=int(row["transaction_count"]),
        )
        for row in (
            await db_session.execute(
                select(excluded).order_by(
                    excluded.c.period.asc(), excluded.c.currency.asc()
                )
            )
        ).mappings()
    ]
    return MetricDataStatusResponse(
        as_of=as_of,
        closed_periods=closed,
        in_progress_period=as_of.in_progress_period,
        adjustability_undecided_total=undecided,
        adjustability_undecided_share=ratio(undecided, outflow),
        total_outflow=outflow,
        excluded_currency=excluded_rows,
        non_krw_transaction_count=await load_non_krw_count(db_session),
    )


def _as_date(value: object) -> date | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value))


def _period_start(period: str) -> date:
    return date.fromisoformat(f"{period}-01")


def _period_end(period: str) -> date:
    start = _period_start(period)
    next_month = date(start.year + start.month // 12, start.month % 12 + 1, 1)
    return date.fromordinal(next_month.toordinal() - 1)
