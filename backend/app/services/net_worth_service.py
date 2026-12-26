"""재무상태 (T061, plan 2.5 and 3.3): net worth reconciliation and emergency fund.

Reconciliation between two asset (net worth) snapshot dates S < E::

    순자산 변화 = 잔여 + 대출 잔액 감소분 + 투자 평가 변동 + 설명되지 않은 차이

- Interval boundary: a snapshot is a balance "as of" the end of its date, so
  it already reflects that day's transactions. The transactions that explain
  the change from S to E are those dated S+1 … E (start exclusive, end
  inclusive). Consecutive intervals therefore never count a day twice.
- 잔여 = income_total − total_outflow over that interval, a SQL aggregate over
  ``vw_metric_flow_lines`` with the monthly-flow formulas
  (``flow_summary_columns``). Nothing is re-summed in Python.
- 대출 잔액 감소분 = loans balance total at S − at E (``vw_snapshot_kind_totals``),
  read from the snapshots only; no interest/principal split.
- 투자 평가 변동 = (investments market value at E − at S) − net investment
  transfers of the interval, where net investment transfer in =
  −(signed sum of 이체 legs a human marked ``investment``).
- 설명되지 않은 차이 = the rest, left as its own item. It is never filled with
  estimated items.

Every snapshot kind keeps its own dates; kinds are never aligned silently.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from sqlalchemy import Date, and_, case, column, func, select, values
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.validation import query_error
from app.models.insurance_contract import InsuranceContract
from app.models.user_profile_snapshot import UserProfileSnapshot
from app.schemas.metrics import MetricAsOf, MetricContract
from app.schemas.net_worth import (
    UNEXPLAINED_SHARE_NOT_COMPUTABLE,
    UNEXPLAINED_SHARE_ZERO_CHANGE,
    EmergencyFundBaseline,
    EmergencyFundResponse,
    EmergencyFundStatus,
    KindChangeWithheldReason,
    KindPairStatus,
    NetWorthMonth,
    NetWorthMonthsResponse,
    NetWorthPoint,
    NetWorthReconciliationResponse,
    OtherKindAsOf,
    ReconciliationFlow,
    ReconciliationInterval,
    ReconciliationItems,
    ReconciliationStatus,
    ReconciliationWithheldReason,
    SnapshotDatesByKind,
    SnapshotIntervalItem,
    SnapshotIntervalsResponse,
    SnapshotKind,
    SnapshotKindPair,
    SnapshotValueWithheldReason,
    TransactionCoverage,
    TransferBreakdown,
)
from app.services.comparison_service import (
    load_periods_with_data,
    median_won,
    period_end,
    period_of,
    period_range,
    period_start,
    shift_period,
)
from app.services.metric_views import (
    EXPENSE,
    FLOW_LINES_VIEW,
    METRIC_CURRENCY,
    METRIC_TRANSACTIONS_VIEW,
    flow_summary_columns,
)
from app.services.metrics_service import build_flow_contract, load_as_of, ratio
from app.services.net_worth_views import (
    NET_WORTH_SNAPSHOTS_VIEW,
    SNAPSHOT_KIND_TOTALS_VIEW,
)
from app.services.settings_service import (
    DEFAULT_COMPARISON_BASELINE_MONTHS,
    baseline_start_period,
    get_comparison_settings,
)

RECONCILIATION_DEFINITION = "net_worth_reconciliation.v1"
EMERGENCY_FUND_DEFINITION = "emergency_fund.v1"

BOUNDARY_RULE = (
    "스냅샷은 그날 끝의 잔액으로 본다. 그래서 시작 스냅샷일의 거래는 이미 시작 잔액에 "
    "들어 있고, 구간의 거래는 시작 스냅샷 다음 날부터 끝 스냅샷일까지(시작 제외, 끝 포함)"
    "다. 이어지는 구간이 같은 날을 두 번 세지 않는다. 스냅샷을 찍은 시각 뒤에 기록된 "
    "같은 날 거래는 설명되지 않은 차이에 남는다."
)
COVERAGE_RULE = (
    "가장 이른 유효 거래일이 구간 첫날 이전이거나 같고, 거래 기준일이 끝 스냅샷일 이후"
    "이거나 같고, 구간에 걸친 달마다 유효 KRW 거래가 하나 이상 있어야 덮었다고 본다."
)
NETTING_RULE = (
    "이체는 원래 부호대로 더한다(받음 +, 보냄 −). 장부 안의 두 계좌 사이 이동은 두 "
    "다리(−X, +X)가 모두 internal_move로 표시되어 그 줄 안에서 0으로 상쇄되므로 두 번 "
    "세지 않는다. investment/savings는 장부 쪽 계좌에서 투자 보유분·저축 예금으로 "
    "나가거나 들어오는 다리에 표시한다. 상대 다리도 장부에 있으면 그 쌍은 장부 안의 "
    "이동이므로 internal_move로 표시한다. 순투자 유입 = −investment_net. 카드결제대금(card_payment)은 이미 지출로 센 돈이라 잔여의 행방과 순투자 유입에서 제외한다."
    " 대출 원금 상환(loan_principal, T106)은 이체 내역에만 보인다. 두 다리가 모두 "
    "지정되면 순액은 0이므로 표시액은 보낸 쪽 합과 받은 쪽 합 중 큰 값이다. 대출 잔액 "
    "감소는 스냅샷에서 읽으므로 이 값을 대조 항목에 더하지 않는다(이중 반영 방지)."
)
INTERVAL_RULE = (
    "구간은 자산(순자산) 스냅샷 날짜 두 개로 정한다. 대출·투자 스냅샷이 두 날짜 모두에 "
    "있고 값이 모두 있으면 observed, 날짜는 맞지만 값이 비면 incomplete로 두고 차이를 "
    "보류한다. 그 종류의 스냅샷이 한 번도 없으면 absent(양 끝 0), 날짜가 맞지 않으면 "
    "mismatched다."
)
KIND_VALUE_BASIS = {
    "loans": "loans.balance 합계 (스냅샷 종류 loans, 숨김 여부와 무관한 전체 행)",
    "investments": "investments.market_value 합계 (스냅샷 종류 investments)",
}
CASH_LIKE_BASIS = (
    "자산 스냅샷의 현금성 자산 = vw_asset_snapshot_canonical.cash_equivalent_total과 같은 "
    "규칙: 사람이 지정한 is_cash_equivalent·liquidity_tier가 먼저, 둘 다 없으면 기존 이름 "
    "규칙. 이름 규칙으로만 판단한 금액은 cash_like_name_rule_total로 따로 보인다."
)
LEGACY_EMERGENCY_FUND = (
    "/api/v1/analytics/liquidity-health의 emergency_fund_months는 legacy다. 분모가 "
    "마감월 필수 지출 + 대출 상환이고 미정 비중을 싣지 않는다. 바뀌지 않았다."
)


def _won(value: object) -> int:
    if value is None:
        return 0
    return int(Decimal(str(value)).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def _as_date(value: object) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value))


def _latest_on_or_before(dates: Iterable[date], limit: date) -> date | None:
    candidates = [value for value in dates if value <= limit]
    return max(candidates) if candidates else None


@dataclass(slots=True)
class _SnapshotContext:
    net_worth: dict[date, dict]
    kind_totals: dict[str, dict[date, dict]]
    insurance_dates: list[date]
    profile_dates: list[date]
    as_of: MetricAsOf
    periods_with_data: frozenset[str]

    @property
    def asset_dates(self) -> list[date]:
        return sorted(self.net_worth)


async def _load_context(db_session: AsyncSession) -> _SnapshotContext:
    net_worth = {
        _as_date(row["snapshot_date"]): dict(row)
        for row in (
            await db_session.execute(select(NET_WORTH_SNAPSHOTS_VIEW))
        ).mappings()
    }
    kind_totals: dict[str, dict[date, dict]] = {"loans": {}, "investments": {}}
    for row in (await db_session.execute(select(SNAPSHOT_KIND_TOTALS_VIEW))).mappings():
        kind_totals[row["kind"]][_as_date(row["snapshot_date"])] = dict(row)

    async def dates(column) -> list[date]:  # type: ignore[no-untyped-def]
        return sorted(
            _as_date(value)
            for value in await db_session.scalars(select(column).distinct())
        )

    return _SnapshotContext(
        net_worth=net_worth,
        kind_totals=kind_totals,
        insurance_dates=await dates(InsuranceContract.snapshot_date),
        profile_dates=await dates(UserProfileSnapshot.snapshot_date),
        as_of=await load_as_of(db_session),
        periods_with_data=await load_periods_with_data(db_session),
    )


def _net_worth_point(row: dict, snapshot_date: date) -> NetWorthPoint:
    return NetWorthPoint(
        snapshot_date=snapshot_date,
        asset_total=_won(row["asset_total"]),
        liability_total=_won(row["liability_total"]),
        # Each total is rounded to the won first, so the identity is exact on
        # the returned numbers.
        net_worth=_won(row["asset_total"]) - _won(row["liability_total"]),
        negative_asset_excluded_total=_won(row["negative_asset_excluded_total"]),
    )


@dataclass(frozen=True, slots=True)
class _KindValue:
    total: int | None
    known_value_total: int | None = None
    withheld_reason: SnapshotValueWithheldReason | None = None


def _kind_value(row: dict | None) -> _KindValue:
    if row is None:
        return _KindValue(total=None, withheld_reason="snapshot_not_available")
    missing = int(row["missing_value_row_count"])
    if missing == 0:
        return _KindValue(total=_won(row["value_total"]))
    return _KindValue(
        total=None,
        known_value_total=_won(row["value_total"])
        if missing < row["row_count"]
        else None,
        withheld_reason="snapshot_value_missing",
    )


def _kind_pair(
    context: _SnapshotContext, kind: SnapshotKind, start: date, end: date
) -> SnapshotKindPair:
    totals = context.kind_totals[kind]
    if not totals:
        return SnapshotKindPair(
            kind=kind,
            pair_status="absent",
            start_as_of=None,
            end_as_of=None,
            start_value=0,
            end_value=0,
            change=0,
            missing_value_row_count=0,
            value_basis=KIND_VALUE_BASIS[kind],
        )
    start_as_of = _latest_on_or_before(totals, start)
    end_as_of = _latest_on_or_before(totals, end)
    start_value = _kind_value(totals[start_as_of] if start_as_of else None)
    end_value = _kind_value(totals[end_as_of] if end_as_of else None)
    missing = sum(
        int(totals[value]["missing_value_row_count"])
        for value in {start_as_of, end_as_of}
        if value is not None
    )
    change_reason: KindChangeWithheldReason | None = None
    pair_status: KindPairStatus
    if start_as_of != start or end_as_of != end:
        pair_status = "mismatched"
        change_reason = "snapshot_dates_mismatched"
    elif missing:
        pair_status = "incomplete"
        change_reason = "snapshot_value_missing"
    else:
        pair_status = "observed"
    return SnapshotKindPair(
        kind=kind,
        pair_status=pair_status,
        start_as_of=start_as_of,
        end_as_of=end_as_of,
        start_value=start_value.total,
        end_value=end_value.total,
        start_known_value_total=start_value.known_value_total,
        end_known_value_total=end_value.known_value_total,
        start_value_withheld_reason=start_value.withheld_reason,
        end_value_withheld_reason=end_value.withheld_reason,
        change=end_value.total - start_value.total
        if change_reason is None
        and start_value.total is not None
        and end_value.total is not None
        else None,
        change_withheld_reason=change_reason,
        missing_value_row_count=missing,
        value_basis=KIND_VALUE_BASIS[kind],
    )


async def _load_interval_totals(
    db_session: AsyncSession, pairs: list[tuple[date, date]]
) -> tuple[dict[date, dict[str, int]], dict[date, int]]:
    """Aggregate only the requested intervals. The end date identifies each pair."""
    if not pairs:
        return {}, {}
    intervals = (
        values(column("start_date", Date), column("end_date", Date))
        .data(pairs)
        .cte("requested_intervals")
    )
    start = min(start for start, _ in pairs)
    end = max(end for _, end in pairs)
    lines = FLOW_LINES_VIEW
    flow_rows = (
        await db_session.execute(
            select(intervals.c.end_date, *flow_summary_columns())
            .select_from(
                intervals.outerjoin(
                    lines,
                    and_(
                        lines.c.date > start,
                        lines.c.date <= end,
                        lines.c.date > intervals.c.start_date,
                        lines.c.date <= intervals.c.end_date,
                    ),
                )
            )
            .group_by(intervals.c.end_date)
        )
    ).mappings()
    tx = METRIC_TRANSACTIONS_VIEW
    non_krw_rows = await db_session.execute(
        select(intervals.c.end_date, func.count())
        .select_from(
            intervals.join(
                tx,
                and_(
                    tx.c.date > intervals.c.start_date,
                    tx.c.date <= intervals.c.end_date,
                ),
            )
        )
        .where(
            tx.c.date > start,
            tx.c.date <= end,
            func.upper(tx.c.currency) != METRIC_CURRENCY,
        )
        .group_by(intervals.c.end_date)
    )
    return (
        {
            _as_date(row["end_date"]): {
                key: int(value or 0) for key, value in row.items() if key != "end_date"
            }
            for row in flow_rows
        },
        {_as_date(end_date): count for end_date, count in non_krw_rows},
    )


@dataclass(slots=True)
class _Reconciliation:
    status: ReconciliationStatus
    reasons: list[str]
    interval: ReconciliationInterval
    start: NetWorthPoint
    end: NetWorthPoint
    kinds: list[SnapshotKindPair]
    other: OtherKindAsOf
    coverage: TransactionCoverage
    flow: ReconciliationFlow
    transfers: TransferBreakdown
    items: ReconciliationItems


def _reconcile(
    context: _SnapshotContext,
    start: date,
    end: date,
    totals: dict[str, int],
    non_krw_count: int,
) -> _Reconciliation:
    first_day = start + timedelta(days=1)
    start_point = _net_worth_point(context.net_worth[start], start)
    end_point = _net_worth_point(context.net_worth[end], end)
    loans = _kind_pair(context, "loans", start, end)
    investments = _kind_pair(context, "investments", start, end)
    kinds = [loans, investments]
    other = OtherKindAsOf(
        insurance_start_as_of=_latest_on_or_before(context.insurance_dates, start),
        insurance_end_as_of=_latest_on_or_before(context.insurance_dates, end),
        profile_start_as_of=_latest_on_or_before(context.profile_dates, start),
        profile_end_as_of=_latest_on_or_before(context.profile_dates, end),
    )

    as_of = context.as_of
    gaps = [
        period
        for period in period_range(period_of(first_day), period_of(end))
        if period not in context.periods_with_data
    ]
    covered = (
        as_of.first_transaction_date is not None
        and as_of.transaction_as_of is not None
        and as_of.first_transaction_date <= first_day
        and as_of.transaction_as_of >= end
        and not gaps
    )
    coverage = TransactionCoverage(
        covered=covered,
        first_transaction_date=as_of.first_transaction_date,
        transaction_as_of=as_of.transaction_as_of,
        periods_without_data=gaps,
        non_krw_transaction_count=non_krw_count,
        rule=COVERAGE_RULE,
    )

    flow = ReconciliationFlow(
        income_total=totals["income_total"],
        total_outflow=totals["total_outflow"],
        committed_loan_total=totals["committed_loan_total"],
        residual=totals["residual"],
        adjustability_undecided_total=totals["adjustability_undecided_total"],
        transaction_count=totals["transaction_count"],
    )
    transfers = TransferBreakdown(
        transfer_net=totals["transfer_net"],
        investment_net=totals["transfer_investment_net"],
        savings_net=totals["transfer_savings_net"],
        investment_savings_net=totals["transfer_investment_savings_net"],
        internal_move_net=totals["transfer_internal_move_net"],
        card_payment_net=totals["transfer_card_payment_net"],
        loan_principal_net=totals["transfer_loan_principal_net"],
        loan_principal_sent_total=totals["transfer_loan_principal_sent_total"],
        loan_principal_received_total=totals["transfer_loan_principal_received_total"],
        loan_principal_amount=totals["transfer_loan_principal_amount"],
        undecided_net=totals["transfer_undecided_net"],
        activity_total=totals["transfer_activity_total"],
        undecided_activity_total=totals["transfer_undecided_activity_total"],
        undecided_share=ratio(
            totals["transfer_undecided_activity_total"],
            totals["transfer_activity_total"],
        ),
        netting_rule=NETTING_RULE,
    )

    loan_decrease = -loans.change if loans.change is not None else None
    net_transfer_in = -transfers.investment_net
    valuation = (
        investments.change - net_transfer_in if investments.change is not None else None
    )
    net_worth_change = end_point.net_worth - start_point.net_worth

    reasons: list[str] = []
    for kind in kinds:
        if kind.pair_status == "mismatched":
            reasons.append(
                f"{kind.kind} 스냅샷 날짜가 구간과 다르다: 시작 {start} 기준 "
                f"{kind.start_as_of}, 끝 {end} 기준 {kind.end_as_of}. 맞추지 않았다."
            )
        elif kind.pair_status == "absent":
            reasons.append(f"{kind.kind} 스냅샷이 한 번도 없어 양 끝을 0으로 두었다.")
        if kind.missing_value_row_count:
            reasons.append(
                f"{kind.kind} 행 {kind.missing_value_row_count}개의 값이 비어 차이를 보류했다."
            )
    if not covered:
        reasons.append(
            "거래 기록이 구간을 덮지 않는다"
            + (f" (자료 없는 달: {', '.join(gaps)})" if gaps else "")
            + "."
        )
    if transfers.undecided_activity_total:
        reasons.append(
            "목적이 정해지지 않은 이체가 있다 "
            f"(이체 금액 기준 미정 비중 {transfers.undecided_share})."
        )
    if coverage.non_krw_transaction_count:
        reasons.append(
            f"원화 외 거래 {coverage.non_krw_transaction_count}건은 합산하지 않았다."
        )

    state: ReconciliationStatus
    unexplained_reason: ReconciliationWithheldReason | None
    if any(kind.pair_status == "mismatched" for kind in kinds):
        state = "snapshot_dates_mismatched"
        unexplained_reason = "snapshot_dates_mismatched"
    elif any(kind.pair_status == "incomplete" for kind in kinds):
        state = "incomplete_snapshot_values"
        unexplained_reason = "snapshot_value_missing"
    elif not covered:
        state = "transactions_not_covered"
        unexplained_reason = "transactions_not_covered"
    elif transfers.undecided_activity_total:
        state = "incomplete_classification"
        unexplained_reason = None
    else:
        state = "complete"
        unexplained_reason = None
    unexplained = (
        net_worth_change - flow.residual - loan_decrease - valuation
        if covered and loan_decrease is not None and valuation is not None
        else None
    )
    if unexplained is None:
        unexplained_share, withheld = None, UNEXPLAINED_SHARE_NOT_COMPUTABLE
    elif net_worth_change == 0:
        unexplained_share, withheld = None, UNEXPLAINED_SHARE_ZERO_CHANGE
    else:
        unexplained_share = round(unexplained / abs(net_worth_change), 4)
        withheld = None
    provisional = valuation is not None and bool(transfers.undecided_activity_total)
    items = ReconciliationItems(
        net_worth_change=net_worth_change,
        residual=flow.residual,
        loan_balance_decrease=loan_decrease,
        investment_valuation_change=valuation,
        unexplained_difference=unexplained,
        investment_value_change=investments.change,
        investment_net_transfer_in=net_transfer_in,
        withheld_reasons={
            field: reason
            for field, reason in {
                "loan_balance_decrease": loans.change_withheld_reason,
                "investment_value_change": investments.change_withheld_reason,
                "investment_valuation_change": investments.change_withheld_reason,
                "unexplained_difference": unexplained_reason,
            }.items()
            if reason is not None
        },
        unexplained_share_of_change=unexplained_share,
        unexplained_share_withheld_reason=withheld,  # type: ignore[arg-type]
        investment_valuation_change_provisional=provisional,
        investment_valuation_change_provisional_reason=(
            "구간에 목적 미정 이체가 있다(이체 |금액| "
            f"{transfers.undecided_activity_total}원). 그중 투자 입금이 있으면 순투자 "
            "유입과 투자 평가 변동이 달라진다. 사람이 목적을 정하기 전까지 잠정값이다."
            if provisional
            else None
        ),
    )
    return _Reconciliation(
        status=state,
        reasons=reasons,
        interval=ReconciliationInterval(
            start_snapshot_date=start,
            end_snapshot_date=end,
            transaction_start_date=first_day,
            transaction_end_date=end,
            boundary_rule=BOUNDARY_RULE,
        ),
        start=start_point,
        end=end_point,
        kinds=kinds,
        other=other,
        coverage=coverage,
        flow=flow,
        transfers=transfers,
        items=items,
    )


RECONCILIATION_FIELD_SCOPES = {
    "items.net_worth_change": "끝 순자산 − 시작 순자산 (자산 스냅샷: 음수 자산 행 제외 자산 − 부채)",
    "items.residual": "잔여 = 수입 − 총지급, 구간(시작 다음 날 … 끝 날)의 vw_metric_flow_lines",
    "items.loan_balance_decrease": "시작 대출 잔액 − 끝 대출 잔액 (스냅샷, 이자·원금 추정 분리 없음)",
    "items.investment_valuation_change": "투자 평가액 변화 − 순투자 유입(−investment_net)",
    "items.unexplained_difference": "나머지. 추정 항목으로 채우지 않는다",
    "items.unexplained_share_of_change": (
        "설명되지 않은 차이 ÷ |순자산 변화|. 부호 있음, 절댓값이 1을 넘을 수 있음. "
        "변화가 0이거나 차이를 계산할 수 없으면 null"
    ),
    "items.investment_valuation_change_provisional": (
        "투자 평가 변동을 계산했고 목적 미정 이체가 있으면 true: 이체 분류에 따라 값이 달라질 수 있다"
    ),
    "items.withheld_reasons": "대출·투자 차이와 설명되지 않은 차이의 필드별 보류 사유",
    "status": (
        "complete는 대조 항목을 모두 계산할 수 있었다는 뜻이지 변화가 설명되었다는 "
        "뜻이 아니다"
    ),
    "transfers.card_payment_net": "카드결제대금 순액(이체에만 포함)",
    "transfers.loan_principal_amount": (
        "대출 원금 상환으로 정한 이체 = max(보낸 쪽, 받은 쪽). 이체에만 보이고 대출 잔액 "
        "감소(스냅샷)와 따로 둔다. 실제 부채 감소로 단정하지 않는다"
    ),
    "transfers.undecided_share": "목적 미정 이체 |금액| ÷ 전체 이체 |금액|",
}


async def get_net_worth_reconciliation(
    db_session: AsyncSession,
    *,
    start_date: date | None,
    end_date: date | None,
) -> NetWorthReconciliationResponse:
    context = await _load_context(db_session)
    asset_dates = context.asset_dates
    if (start_date is None) != (end_date is None):
        missing_param = "end_date" if end_date is None else "start_date"
        raise query_error(
            missing_param, "start_date와 end_date는 함께 주거나 함께 생략한다."
        )
    if start_date is not None and end_date is not None:
        missing = [
            value for value in (start_date, end_date) if value not in context.net_worth
        ]
        if missing:
            raise query_error(
                "start_date" if start_date in missing else "end_date",
                "자산 스냅샷이 없는 날짜다: "
                + ", ".join(value.isoformat() for value in missing)
                + ". /metrics/net-worth/intervals에서 날짜를 고른다.",
                value=missing[0].isoformat(),
            )
        if start_date >= end_date:
            raise query_error(
                "start_date",
                "start_date는 end_date보다 앞서야 한다.",
                value=start_date.isoformat(),
            )
    elif len(asset_dates) >= 2:
        start_date, end_date = asset_dates[-2], asset_dates[-1]

    if start_date is None or end_date is None:
        contract = await build_flow_contract(
            db_session,
            definition=RECONCILIATION_DEFINITION,
            scope="순자산 대조: 자산 스냅샷 두 개가 없어 계산하지 않았다.",
            start_date=None,
            end_date=None,
            include_undecided=False,
        )
        return NetWorthReconciliationResponse(
            status="no_snapshot_pair",
            status_reasons=[
                f"자산(순자산) 스냅샷 날짜가 {len(asset_dates)}개뿐이라 구간을 만들 수 없다."
            ],
            interval=None,
            net_worth_start=None,
            net_worth_end=None,
            kinds=[],
            other_kinds=None,
            transactions=None,
            flow=None,
            transfers=None,
            items=None,
            contract=contract,
        )

    flow_totals, non_krw_counts = await _load_interval_totals(
        db_session, [(start_date, end_date)]
    )
    result = _reconcile(
        context,
        start_date,
        end_date,
        flow_totals[end_date],
        non_krw_counts.get(end_date, 0),
    )
    contract = await build_flow_contract(
        db_session,
        definition=RECONCILIATION_DEFINITION,
        scope=(
            "순자산 대조: 두 자산 스냅샷 사이의 순자산 변화를 같은 구간의 거래 기록(잔여)과 "
            "대출·투자 스냅샷 차이로 설명하고 나머지를 설명되지 않은 차이로 남긴다"
        ),
        start_date=result.interval.transaction_start_date,
        end_date=result.interval.transaction_end_date,
        field_scopes=RECONCILIATION_FIELD_SCOPES,
    )
    return NetWorthReconciliationResponse(
        status=result.status,
        status_reasons=result.reasons,
        interval=result.interval,
        net_worth_start=result.start,
        net_worth_end=result.end,
        kinds=result.kinds,
        other_kinds=result.other,
        transactions=result.coverage,
        flow=result.flow,
        transfers=result.transfers,
        items=result.items,
        contract=contract,
    )


async def list_net_worth_months(db_session: AsyncSession) -> NetWorthMonthsResponse:
    last_closed = (await load_as_of(db_session)).last_closed_period
    threshold = 7
    points: dict[str, NetWorthPoint] = {}
    if last_closed:
        snapshots = NET_WORTH_SNAPSHOTS_VIEW
        rows = await db_session.execute(
            select(snapshots)
            .where(snapshots.c.snapshot_date <= period_end(last_closed))
            .order_by(snapshots.c.snapshot_date)
        )
        # The last observed asset point wins within each month. Missing months
        # have no point, so the next pair spans the whole gap.
        for row in rows.mappings():
            day = _as_date(row["snapshot_date"])
            points[period_of(day)] = _net_worth_point(dict(row), day)
    months = []
    periods = list(points)
    for previous, period in zip(periods, periods[1:], strict=False):
        start, end = points[previous], points[period]
        start_gap = (period_end(previous) - start.snapshot_date).days
        end_gap = (period_end(period) - end.snapshot_date).days
        months.append(
            NetWorthMonth(
                period=period,
                covers_periods=period_range(shift_period(previous, 1), period),
                start_snapshot_date=start.snapshot_date,
                end_snapshot_date=end.snapshot_date,
                start_days_before_month_end=start_gap,
                end_days_before_month_end=end_gap,
                far_from_month_end=max(start_gap, end_gap) > threshold,
                net_worth_start=start.net_worth,
                net_worth_end=end.net_worth,
                net_worth_change=end.net_worth - start.net_worth,
            )
        )
    return NetWorthMonthsResponse(
        months=months[::-1],
        last_closed_period=last_closed,
        far_from_month_end_days=threshold,
        month_rule="거래 마감월마다 마지막 자산 스냅샷을 사용합니다. 직전 스냅샷 월의 마지막 기록 다음 날부터 해당 월의 마지막 기록일까지이며, 기록이 없는 달은 다음 구간에 포함합니다.",
    )


async def list_snapshot_intervals(
    db_session: AsyncSession, *, limit: int
) -> SnapshotIntervalsResponse:
    context = await _load_context(db_session)
    asset_dates = context.asset_dates
    pairs = list(zip(asset_dates, asset_dates[1:], strict=False))[::-1][:limit]
    flow_totals, non_krw_counts = await _load_interval_totals(db_session, pairs)
    intervals = []
    for start, end in pairs:
        result = _reconcile(
            context, start, end, flow_totals[end], non_krw_counts.get(end, 0)
        )
        intervals.append(
            SnapshotIntervalItem(
                start_snapshot_date=start,
                end_snapshot_date=end,
                status=result.status,
                net_worth_change=result.items.net_worth_change,
                unexplained_difference=result.items.unexplained_difference,
                unexplained_difference_withheld_reason=result.items.withheld_reasons.get(
                    "unexplained_difference"
                ),
                transfer_undecided_share=result.transfers.undecided_share,
                unexplained_share_of_change=result.items.unexplained_share_of_change,
                investment_valuation_change_provisional=(
                    result.items.investment_valuation_change_provisional
                ),
            )
        )

    def newest_first(values: Iterable[date]) -> list[date]:
        return sorted(values, reverse=True)

    return SnapshotIntervalsResponse(
        snapshot_dates=SnapshotDatesByKind(
            assets=newest_first(asset_dates),
            loans=newest_first(context.kind_totals["loans"]),
            investments=newest_first(context.kind_totals["investments"]),
            insurance=newest_first(context.insurance_dates),
            profile=newest_first(context.profile_dates),
        ),
        intervals=intervals,
        interval_rule=INTERVAL_RULE,
    )


# --------------------------------------------------------------------------
# Emergency fund months (plan 3.3: moved to 재무상태 with an explicit formula).
# --------------------------------------------------------------------------


async def _recent_closed_baseline(
    db_session: AsyncSession, as_of: MetricAsOf
) -> EmergencyFundBaseline:
    """The comparison contract's baseline months, ending at the last closed month.

    Same walk as ``resolve_comparison_window`` (skip months without data, stop
    before the first full month or before the configured baseline start
    month), including the last closed month itself.
    """
    settings = await get_comparison_settings(db_session)
    start_period = baseline_start_period(settings.baseline_start_date)
    requested = DEFAULT_COMPARISON_BASELINE_MONTHS
    last_closed = as_of.last_closed_period
    periods: list[str] = []
    skipped: list[str] = []
    limited_by: Literal["data_start", "baseline_start_date"] | None = None
    if as_of.first_transaction_date is not None and last_closed is not None:
        first_full_period = period_of(as_of.first_transaction_date)
        if as_of.first_transaction_date.day != 1:
            first_full_period = shift_period(first_full_period, 1)
        with_data = await load_periods_with_data(db_session)
        candidate = last_closed
        while len(periods) < requested:
            if candidate < first_full_period:
                limited_by = "data_start"
                break
            if start_period is not None and candidate < start_period:
                limited_by = "baseline_start_date"
                break
            (periods if candidate in with_data else skipped).append(candidate)
            candidate = shift_period(candidate, -1)
    else:
        limited_by = "data_start"
    count = len(periods)
    return EmergencyFundBaseline(
        months_requested=requested,
        periods=sorted(periods),
        month_count=count,
        status="none"
        if count == 0
        else "full"
        if count >= requested
        else "fewer_than_requested",
        limited_by=limited_by,
        baseline_start_date=settings.baseline_start_date,
        skipped_periods=sorted(skipped),
        last_closed_period=last_closed,
    )


async def get_emergency_fund(db_session: AsyncSession) -> EmergencyFundResponse:
    as_of = await load_as_of(db_session)
    snapshot = NET_WORTH_SNAPSHOTS_VIEW
    latest = (
        (
            await db_session.execute(
                select(snapshot).order_by(snapshot.c.snapshot_date.desc()).limit(1)
            )
        )
        .mappings()
        .one_or_none()
    )
    baseline = await _recent_closed_baseline(db_session, as_of)
    lines = FLOW_LINES_VIEW
    months = []
    if baseline.periods:
        summary_columns = {expr.key: expr for expr in flow_summary_columns()}
        months = [
            dict(row)
            for row in (
                await db_session.execute(
                    select(
                        summary_columns["protected_spend"],
                        summary_columns["ongoing_outflow"],
                        summary_columns["adjustability_undecided_total"],
                        summary_columns["total_outflow"],
                        func.count(
                            case(
                                (
                                    and_(
                                        lines.c.type == EXPENSE,
                                        lines.c.adjustability == "undecided",
                                    ),
                                    lines.c.transaction_id,
                                )
                            ).distinct()
                        ).label("undecided_count"),
                    )
                    .where(
                        lines.c.date >= period_start(baseline.periods[0]),
                        lines.c.date <= period_end(baseline.periods[-1]),
                        lines.c.period.in_(baseline.periods),
                    )
                    .group_by(lines.c.period)
                )
            ).mappings()
        ]
    ongoing = median_won([int(row["ongoing_outflow"]) for row in months])
    protected = median_won([int(row["protected_spend"]) for row in months])
    undecided = median_won(
        [int(row["adjustability_undecided_total"]) for row in months]
    )
    undecided_total = sum(int(row["adjustability_undecided_total"]) for row in months)
    undecided_count = sum(int(row["undecided_count"]) for row in months)
    undecided_share = ratio(
        undecided_total, sum(int(row["total_outflow"]) for row in months)
    )
    cash = _won(latest["cash_like_total"]) if latest is not None else None
    name_rule = (
        _won(latest["cash_like_name_rule_total"]) if latest is not None else None
    )
    fund_months = (
        round(cash / protected, 2)
        if cash is not None and protected is not None and protected > 0
        else None
    )

    reasons: list[str] = []
    state: EmergencyFundStatus
    if latest is None:
        state = "no_asset_snapshot"
        reasons.append("자산 스냅샷이 없다.")
    elif protected is None or protected <= 0:
        state = "no_baseline"
        reasons.append(
            "기준으로 사용할 마감월이 없어 비상금 개월 수를 계산할 수 없다."
            if protected is None
            else f"기준 기간의 월 보호 지급 중앙값이 {protected:,}원으로 0 이하라 보호 지급 기준 개월 수를 계산할 수 없다."
        )
    elif undecided_count:
        state = "incomplete_classification"
    else:
        state = "complete"
    if undecided_count:
        reasons.append(
            f"기준 기간에 조정 가능성이 미정인 지출 거래가 {undecided_count}건 있다. "
            "분류 결과에 따라 월 보호 지급이 달라질 수 있다."
        )
    if name_rule:
        reasons.append(
            "현금성 자산 일부는 사람이 지정한 유동성 정보 없이 기존 이름 규칙으로 판단했다."
        )
    if latest is not None and as_of.transaction_as_of is not None:
        reasons.append(
            f"자산 스냅샷 기준일 {_as_date(latest['snapshot_date'])}과 거래 기준일 "
            f"{as_of.transaction_as_of}은 따로 표시한다."
        )

    contract: MetricContract = await build_flow_contract(
        db_session,
        definition=EMERGENCY_FUND_DEFINITION,
        scope=(
            "비상금 개월 수 = 최신 자산 스냅샷의 현금성 자산 ÷ 자료가 있는 최근 완전한 마감월(최대 6개) 보호 "
            "지급의 중앙값. 보호 지급 = 조정 가능성 protected 지출(대출·할부 포함). "
            "경상 기준은 같은 현금성 자산을 같은 기간의 월별 총지급에서 일회성을 뺀 금액의 중앙값으로 나눈다."
        ),
        start_date=period_start(baseline.periods[0]) if baseline.periods else None,
        end_date=period_end(baseline.periods[-1]) if baseline.periods else None,
        include_undecided=False,
        field_scopes={
            "monthly_ongoing_outflow": "같은 기준 마감월 ongoing_outflow의 중앙값",
            "ongoing_fund_months": "cash_like_total ÷ monthly_ongoing_outflow, 소수 둘째 자리",
            "monthly_protected_outflow": "기준 마감월 protected_spend의 중앙값 (vw_monthly_flow_summary)",
            "cash_like_total": "최신 자산 스냅샷 현금성 자산 (vw_net_worth_snapshots)",
            "adjustability_undecided_transaction_count": "기준 마감월의 조정 가능성 미정 지출 거래 건수 (환불·상쇄 포함)",
            "emergency_fund_months": "cash_like_total ÷ monthly_protected_outflow, 소수 둘째 자리",
        },
    )
    if baseline.periods:
        contract.adjustability_undecided_total = undecided_total
        contract.adjustability_undecided_share = undecided_share
    return EmergencyFundResponse(
        status=state,
        status_reasons=reasons,
        asset_snapshot_date=_as_date(latest["snapshot_date"])
        if latest is not None
        else None,
        cash_like_total=cash,
        cash_like_name_rule_total=name_rule,
        cash_like_basis=CASH_LIKE_BASIS,
        monthly_ongoing_outflow=ongoing,
        ongoing_fund_months=round(cash / ongoing, 2)
        if cash is not None and ongoing is not None and ongoing > 0
        else None,
        monthly_protected_outflow=protected,
        monthly_adjustability_undecided_outflow=undecided,
        adjustability_undecided_share=undecided_share,
        adjustability_undecided_transaction_count=undecided_count,
        emergency_fund_months=fund_months,
        baseline=baseline,
        legacy_surface=LEGACY_EMERGENCY_FUND,
        contract=contract,
    )
