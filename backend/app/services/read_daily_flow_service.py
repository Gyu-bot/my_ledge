"""Day-by-day flow of one month for the read surface (T087).

Uses ``vw_metric_flow_lines`` like the monthly flow, so the days of a month
add up to that month's ``income_total``, ``total_outflow`` and ``residual``.
"""

from collections import defaultdict
from datetime import date

from sqlalchemy import and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.read_surface import (
    STATUS_LABELS,
    ReadDailyFlowData,
    ReadDailyFlowDay,
    ReadDailyFlowResponse,
)
from app.services.metric_views import EXPENSE, FLOW_LINES_VIEW, INCOME
from app.services.metrics_service import build_flow_contract, load_as_of, month_status
from app.services.read_commitments_service import _period_bounds as period_bounds
from app.services.read_surface_service import (
    basis_from_contract,
    common_labels,
    load_single_period_scope,
    read_as_of,
    resolve_status,
    scope_classification,
)

DAILY_FLOW_DEFINITION = "daily_flow.v1"
_FIELDS = ("income", "outflow", "loan_outflow", "one_off_outflow")


async def read_daily_flow(
    db_session: AsyncSession, *, period: str | None
) -> ReadDailyFlowResponse:
    as_of = await load_as_of(db_session)
    target = period or as_of.in_progress_period or as_of.last_closed_period
    days: dict[date, dict[str, int]] = defaultdict(lambda: dict.fromkeys(_FIELDS, 0))
    start = end = None
    if target is not None:
        start, end = period_bounds(target)
        lines = FLOW_LINES_VIEW
        expense = lines.c.type == EXPENSE

        def total(condition, value):  # type: ignore[no-untyped-def]
            return func.coalesce(func.sum(case((condition, value), else_=0)), 0)

        for row in await db_session.execute(
            select(
                lines.c.date,
                total(lines.c.type == INCOME, lines.c.amount).label("income"),
                total(expense, -lines.c.amount).label("outflow"),
                total(
                    and_(expense, lines.c.commitment_kind == "loan"), -lines.c.amount
                ).label("loan_outflow"),
                total(
                    and_(expense, lines.c.one_off_event_id.is_not(None)),
                    -lines.c.amount,
                ).label("one_off_outflow"),
            )
            .where(lines.c.period == target, lines.c.type.in_([INCOME, EXPENSE]))
            .group_by(lines.c.date)
        ):
            days[date.fromisoformat(str(row.date)[:10])] = {
                name: int(getattr(row, name) or 0) for name in _FIELDS
            }
    contract = await build_flow_contract(
        db_session,
        definition=DAILY_FLOW_DEFINITION,
        scope=(
            "한 달의 날짜별 흐름: 월 흐름표와 같은 줄을 거래일로 묶는다. 수입과 순지출"
            "(환불 차감)만 있고 이체는 없다. 날짜별 합은 그 달 월 흐름표와 같다."
        ),
        start_date=start,
        end_date=end,
    )
    scope = await load_single_period_scope(db_session, as_of=as_of, period=target)
    classification = scope_classification(scope)
    state, reasons = resolve_status(
        as_of=as_of,
        scope=scope,
        classification=classification,
        non_krw_count=contract.non_krw_transaction_count,
    )
    items = []
    running = 0
    for on, values in sorted(days.items()):
        running += values["income"] - values["outflow"]
        items.append(
            ReadDailyFlowDay(
                date=on,
                net=values["income"] - values["outflow"],
                cumulative_net=running,
                **values,
            )
        )
    recorded_through = (
        min(end, as_of.transaction_as_of)
        if end is not None
        and start is not None
        and as_of.transaction_as_of is not None
        and as_of.transaction_as_of >= start
        else None
    )
    return ReadDailyFlowResponse(
        surface="daily_flow",
        surface_label="날짜별 흐름",
        questions=["Q1"],
        status=state,
        status_label=STATUS_LABELS[state],
        status_reasons=reasons,
        as_of=read_as_of(as_of),
        period_scope=scope,
        classification=classification,
        basis=basis_from_contract(
            contract,
            [
                "거래가 없는 날은 넣지 않는다. recorded_through 뒤의 날짜는 0원이 아니라 "
                "아직 기록되지 않은 날이다.",
                "누적은 그 달 1일부터 들어온 돈에서 나간 돈을 뺀 값이며 계좌 잔액이 아니다.",
            ],
        ),
        labels={
            **common_labels(),
            "daily_flow.income": "수입",
            "daily_flow.outflow": "순지출(환불 차감)",
            "daily_flow.loan_outflow": "순지출 중 대출 상환",
            "daily_flow.one_off_outflow": "순지출 중 일회성",
            "daily_flow.net": "수입 − 순지출",
            "daily_flow.cumulative_net": "1일부터의 누적",
        },
        data=ReadDailyFlowData(
            period=target,
            period_month_status=month_status(target, as_of) if target else None,  # type: ignore[arg-type]
            recorded_through=recorded_through,
            items=items,
        ),
    )
