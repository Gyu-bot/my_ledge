"""Agent read surface (T060): one envelope over the metric views.

The read surface reuses the services the screens use (``metrics_service``,
``comparison_service``) and therefore the same SQL views. This module only
adds the shared envelope: status vocabulary, period coverage, per-kind
as-of dates, classification completeness, one basis block, and Korean labels.
It never re-sums transaction amounts in Python.
"""

from datetime import date

from sqlalchemy import and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement

from app.core.validation import query_error
from app.models.nature_axes import RecurringCommitment
from app.schemas.metrics import (
    MONTH_DATA_COVERAGE_LABELS,
    MONTH_DATA_COVERAGE_REASON_LABELS,
    MONTH_DATA_COVERAGE_RULE,
    MetricAsOf,
    MetricContract,
    MetricInclusion,
    SpendScope,
)
from app.schemas.comparison import (
    ComparisonAdjustabilityView,
    ContributionItem,
    OneOffMode,
    PartialMonthMode,
)
from app.schemas.read_surface import (
    ADJUSTABILITY_LABELS,
    ADJUSTABILITY_SOURCE_LABELS,
    COMMITMENT_KIND_LABELS,
    COVERAGE_LABELS,
    FLOW_ROW_LABELS,
    FLOW_SECTION_LABELS,
    MONTH_STATUS_LABELS,
    PAYMENT_FORM_LABELS,
    QUESTION_LABELS,
    SNAPSHOT_KIND_LABELS,
    STATUS_LABELS,
    STATUS_REASON_LABELS,
    ClassificationCompleteness,
    ContributionListSummary,
    CoverageGap,
    ReadAsOf,
    ReadBasis,
    ReadClassificationState,
    ReadComparisonData,
    ReadComparisonResponse,
    ReadContributionsData,
    ReadContributionsResponse,
    ReadDataStatusData,
    ReadDataStatusResponse,
    ReadMonthlyFlowData,
    ReadMonthlyFlowResponse,
    ReadOneOffEventsData,
    ReadOneOffEventsResponse,
    ReadMonthProjectionResponse,
    ReadProjectionAsOf,
    ReadPeriodScope,
    ReadPeriodState,
    ReadSpendCubeData,
    ReadSpendCubeResponse,
    ReadStatusReason,
    SnapshotKindStatus,
)
from app.services.comparison_service import (
    FLOW_MEASURES,
    contribution_line_conditions,
    get_change_contributions,
    get_monthly_flow_comparison,
)
from app.services.one_off_event_service import list_events
from app.services.metric_views import EXPENSE, FLOW_LINES_VIEW, flow_summary_columns
from app.services.metrics_service import (
    ONE_OFF_MODE_LABELS,
    SPEND_SCOPE_LABELS,
    get_metric_data_status,
    get_monthly_flow,
    get_spend_cube,
    load_as_of,
    line_date_filters,
    month_data_coverage,
    build_flow_contract,
    period_filters,
    ratio,
    spend_cube_line_conditions,
    uncategorized_expense_line,
)

MONTH_END_FORECAST_LOCATION = {
    "path": "/api/v1/read/month-projection",
    "field": "data",
    "note": (
        "진행월 월말 순현금흐름 전망은 전용 읽기 응답이 같은 T064 계산으로 낸다. "
        "이 표면은 전망을 다시 계산하거나 관측값과 합치지 않는다."
    ),
}

MAX_PERIOD_SPAN = 240

MONTHLY_FLOW_FIELD_LABELS: dict[str, str] = {
    **dict(FLOW_MEASURES),
    "residual_rate": "현금 잔여율",
    "transfer_card_payment_net": "카드결제대금",
    "transfer_loan_principal_net": "대출 원금 상환 이체 순액",
    "transfer_loan_principal_sent_total": "대출 원금 상환 보낸 쪽 합계",
    "transfer_loan_principal_received_total": "대출 원금 상환 받은 쪽 합계",
    "transfer_loan_principal_amount": "대출 원금 상환(잔여의 행방)",
    "transfer_activity_total": "이체 총액(양방향)",
    "other_type_total": "기타 유형 합계",
    "refund_total": "환불 합계",
    "signed_total": "원부호 합계",
    "transaction_count": "거래 수",
    "adjustability_undecided_share": "조정 가능성 미정 비중",
    "adjustability_source_totals": "조정 가능성 출처별 순지출",
}


# --------------------------------------------------------------------------
# Envelope building blocks.
# --------------------------------------------------------------------------


def read_as_of(as_of: MetricAsOf) -> ReadAsOf:
    return ReadAsOf(
        transaction_as_of=as_of.transaction_as_of,
        first_transaction_date=as_of.first_transaction_date,
        last_closed_period=as_of.last_closed_period,
        in_progress_period=as_of.in_progress_period,
        snapshot_as_of=as_of.snapshot_as_of,
    )


def period_of(value: date) -> str:
    return f"{value.year:04d}-{value.month:02d}"


def period_range(start_period: str, end_period: str) -> list[str]:
    if end_period < start_period:
        raise query_error(
            "end_period", "end_period must not be before start_period", value=end_period
        )
    year, month = (int(part) for part in start_period.split("-"))
    periods: list[str] = []
    while True:
        current = f"{year:04d}-{month:02d}"
        periods.append(current)
        if current >= end_period:
            break
        if len(periods) > MAX_PERIOD_SPAN:
            raise query_error(
                "start_period",
                f"period span must be at most {MAX_PERIOD_SPAN} months",
                value=start_period,
            )
        month += 1
        if month == 13:
            year, month = year + 1, 1
    return periods


COMPLETENESS_KEYS = (
    "adjustability_undecided_transaction_count",
    "adjustability_undecided_gross_total",
    "expense_gross_total",
)


def _completeness_columns() -> list[ColumnElement]:
    """Classification completeness measures that cannot cancel out.

    Over expense lines of ``vw_metric_flow_lines``: the number of
    transactions with an undecided line and absolute-value sums, so an
    undecided payment and an undecided refund never net to "complete".
    """
    lines = FLOW_LINES_VIEW
    expense = lines.c.type == EXPENSE
    undecided = and_(expense, lines.c.adjustability == "undecided")
    return [
        func.count(func.distinct(case((undecided, lines.c.transaction_id)))).label(
            "adjustability_undecided_transaction_count"
        ),
        func.coalesce(
            func.sum(case((undecided, func.abs(lines.c.amount)), else_=0)), 0
        ).label("adjustability_undecided_gross_total"),
        func.coalesce(
            func.sum(case((expense, func.abs(lines.c.amount)), else_=0)), 0
        ).label("expense_gross_total"),
    ]


async def load_completeness(
    db_session: AsyncSession, conditions: list[ColumnElement[bool]] | None = None
) -> dict[str, int]:
    """Completeness measures over expense lines matching ``conditions``."""
    lines = FLOW_LINES_VIEW
    row = (
        (
            await db_session.execute(
                select(*_completeness_columns()).where(
                    lines.c.type == EXPENSE, *(conditions or [])
                )
            )
        )
        .mappings()
        .one()
    )
    return {key: int(row[key] or 0) for key in COMPLETENESS_KEYS}


async def load_period_summaries(
    db_session: AsyncSession,
    *,
    start_period: str | None = None,
    end_period: str | None = None,
) -> dict[str, dict[str, int]]:
    """Monthly flow totals and expense completeness in one scoped aggregate."""
    lines = FLOW_LINES_VIEW
    flow_columns = {column.key: column for column in flow_summary_columns(lines)}
    fields = ("transaction_count", "total_outflow", "adjustability_undecided_total")
    query = (
        select(
            lines.c.period,
            *(flow_columns[name] for name in fields),
            *_completeness_columns(),
        )
        .where(*period_filters(lines.c.period, start_period, end_period))
        .group_by(lines.c.period)
    )
    return {
        row["period"]: {name: int(row[name]) for name in (*fields, *COMPLETENESS_KEYS)}
        for row in (await db_session.execute(query)).mappings()
    }


def imported_bounds(as_of: MetricAsOf) -> tuple[str, str] | None:
    if as_of.first_transaction_date is None or as_of.transaction_as_of is None:
        return None
    return period_of(as_of.first_transaction_date), period_of(as_of.transaction_as_of)


def period_state(
    period: str,
    *,
    as_of: MetricAsOf,
    summaries: dict[str, dict[str, int]],
) -> ReadPeriodState:
    bounds = imported_bounds(as_of)
    if bounds is None or not (bounds[0] <= period <= bounds[1]):
        return ReadPeriodState(
            period=period,
            coverage="not_imported",
            coverage_label=COVERAGE_LABELS["not_imported"],
            status="not_imported",
            status_label=STATUS_LABELS["not_imported"],
        )
    values = summaries.get(period, {})
    count = values.get("transaction_count", 0)
    outflow = values.get("total_outflow", 0)
    undecided = values.get("adjustability_undecided_total", 0)
    undecided_count = values.get("adjustability_undecided_transaction_count", 0)
    undecided_gross = values.get("adjustability_undecided_gross_total", 0)
    expense_gross = values.get("expense_gross_total", 0)
    month_status = (
        "closed"
        if as_of.last_closed_period is not None and period <= as_of.last_closed_period
        else "in_progress"
    )
    if count == 0:
        state = "no_transactions"
    elif undecided_count > 0:
        state = "classification_incomplete"
    else:
        state = "ok"
    data_coverage, coverage_reasons = month_data_coverage(
        period,
        first_transaction_date=as_of.first_transaction_date,
        transaction_as_of=as_of.transaction_as_of,
        has_transactions=count > 0,
    )
    return ReadPeriodState(
        period=period,
        coverage="imported",
        coverage_label=COVERAGE_LABELS["imported"],
        month_status=month_status,
        status=state,
        status_label=STATUS_LABELS[state],
        transaction_count=count,
        total_outflow=outflow,
        adjustability_undecided_total=undecided,
        adjustability_undecided_share=ratio(undecided, outflow),
        adjustability_undecided_transaction_count=undecided_count,
        adjustability_undecided_gross_total=undecided_gross,
        expense_gross_total=expense_gross,
        adjustability_undecided_gross_share=ratio(undecided_gross, expense_gross),
        data_coverage=data_coverage,  # type: ignore[arg-type]
        data_coverage_label=MONTH_DATA_COVERAGE_LABELS[data_coverage],
        data_coverage_reasons=coverage_reasons,  # type: ignore[arg-type]
    )


def build_period_scope(
    *,
    as_of: MetricAsOf,
    summaries: dict[str, dict[str, int]],
    start_period: str | None,
    end_period: str | None,
) -> ReadPeriodScope:
    bounds = imported_bounds(as_of)
    start = start_period or (bounds[0] if bounds else None)
    end = end_period or (bounds[1] if bounds else None)
    if start is None and end is not None:
        start = end
    if end is None and start is not None:
        end = max(start, bounds[1]) if bounds else start
    periods = (
        []
        if start is None or end is None
        else [
            period_state(period, as_of=as_of, summaries=summaries)
            for period in period_range(start, end)
        ]
    )
    return ReadPeriodScope(start_period=start, end_period=end, periods=periods)


def classification_state(
    undecided_total: int,
    outflow: int,
    *,
    undecided_count: int = 0,
    undecided_gross: int = 0,
    expense_gross: int = 0,
) -> ReadClassificationState:
    return ReadClassificationState(
        adjustability_undecided_total=undecided_total,
        total_outflow=outflow,
        adjustability_undecided_share=ratio(undecided_total, outflow),
        complete=undecided_count == 0,
        adjustability_undecided_transaction_count=undecided_count,
        adjustability_undecided_gross_total=undecided_gross,
        expense_gross_total=expense_gross,
        adjustability_undecided_gross_share=ratio(undecided_gross, expense_gross),
    )


def classification_from_completeness(
    undecided_total: int, outflow: int, measures: dict[str, int]
) -> ReadClassificationState:
    return classification_state(
        undecided_total,
        outflow,
        undecided_count=measures["adjustability_undecided_transaction_count"],
        undecided_gross=measures["adjustability_undecided_gross_total"],
        expense_gross=measures["expense_gross_total"],
    )


def scope_classification(scope: ReadPeriodScope) -> ReadClassificationState:
    imported = [item for item in scope.periods if item.coverage == "imported"]
    return classification_state(
        sum(item.adjustability_undecided_total for item in imported),
        sum(item.total_outflow for item in imported),
        undecided_count=sum(
            item.adjustability_undecided_transaction_count for item in imported
        ),
        undecided_gross=sum(
            item.adjustability_undecided_gross_total for item in imported
        ),
        expense_gross=sum(item.expense_gross_total for item in imported),
    )


def missing_attributes_detail(*, cycle: int, adjustability: int) -> str:
    """Name only the attributes that are actually missing; a zero says nothing."""
    parts = [("주기 미기록", cycle), ("조정 가능성 미정", adjustability)]
    return ", ".join(f"{label} {count}건" for label, count in parts if count)


def _reason(code: str, periods: list[str] | None = None, detail: str | None = None):
    return ReadStatusReason(
        code=code,  # type: ignore[arg-type]
        label=STATUS_REASON_LABELS[code],
        periods=periods or [],
        detail=detail,
    )


def resolve_status(
    *,
    as_of: MetricAsOf,
    scope: ReadPeriodScope | None,
    classification: ReadClassificationState | None,
    non_krw_count: int = 0,
    extra_incomplete: list[ReadStatusReason] | None = None,
    undecided_periods: list[str] | None = None,
) -> tuple[str, list[ReadStatusReason]]:
    """Single status for a response plus every reason that applies.

    Precedence: not_imported > no_transactions > classification_incomplete > ok.
    query_failed is never returned here (it is an HTTP 503 body).
    """
    reasons: list[ReadStatusReason] = []
    if as_of.transaction_as_of is None:
        return "not_imported", [_reason("no_transactions_imported")]
    resolved = "ok"
    if scope is not None and scope.periods:
        missing = [p.period for p in scope.periods if p.coverage == "not_imported"]
        empty = [p.period for p in scope.periods if p.status == "no_transactions"]
        in_progress = [
            p.period for p in scope.periods if p.month_status == "in_progress"
        ]
        if missing:
            reasons.append(_reason("periods_not_imported", missing))
        if empty:
            reasons.append(_reason("periods_without_transactions", empty))
        if in_progress:
            reasons.append(_reason("in_progress_month_included", in_progress))
        imported = [p for p in scope.periods if p.coverage == "imported"]
        if not imported:
            return "not_imported", reasons
        if all(p.transaction_count == 0 for p in imported):
            return "no_transactions", reasons
    if classification is not None and not classification.complete:
        resolved = "classification_incomplete"
        reasons.append(
            _reason(
                "adjustability_undecided",
                undecided_periods
                if undecided_periods is not None
                else [
                    p.period
                    for p in (scope.periods if scope else [])
                    if p.adjustability_undecided_transaction_count
                ],
            )
        )
    if extra_incomplete:
        resolved = "classification_incomplete"
        reasons.extend(extra_incomplete)
    if non_krw_count:
        reasons.append(
            _reason("non_krw_excluded", detail=f"{non_krw_count}건 제외(전체 기간)")
        )
    return resolved, reasons


CLASSIFICATION_COMPLETENESS_RULE = (
    "classification.complete는 조정 가능성 미정 지출 거래가 0건일 때만 true다. "
    "adjustability_undecided_share는 환불을 뺀 순액 비중이라 부호가 있고 0–1 밖일 수 "
    "있다. 상쇄되지 않는 완성도는 adjustability_undecided_transaction_count와 "
    "adjustability_undecided_gross_share(미정 줄 |금액| 합 ÷ 지출 줄 |금액| 합, 0–1)다."
)


def basis_rules(inclusion: MetricInclusion) -> dict[str, str]:
    return {
        "basis_view": inclusion.basis_view,
        "currency": inclusion.currency,
        "excluded": ", ".join(inclusion.excluded),
        "sign_convention": inclusion.sign_convention,
        "refunds": inclusion.refunds,
        "transfers": inclusion.transfers,
        "loans": inclusion.loans,
        "period_attribution": inclusion.period_attribution,
        "classification_completeness": CLASSIFICATION_COMPLETENESS_RULE,
        "month_data_coverage": MONTH_DATA_COVERAGE_RULE,
    }


def basis_from_contract(
    contract: MetricContract, assumptions: list[str] | None = None
) -> ReadBasis:
    return ReadBasis(
        definition=contract.definition,
        scope=contract.scope,
        rules=basis_rules(contract.inclusion),
        field_scopes=dict(contract.field_scopes),
        assumptions=assumptions or [],
    )


def common_labels() -> dict[str, str]:
    return {
        **{f"status.{key}": value for key, value in STATUS_LABELS.items()},
        **{f"month_status.{key}": value for key, value in MONTH_STATUS_LABELS.items()},
        **{f"coverage.{key}": value for key, value in COVERAGE_LABELS.items()},
        **{f"snapshot.{key}": value for key, value in SNAPSHOT_KIND_LABELS.items()},
        **{
            f"data_coverage.{key}": value
            for key, value in MONTH_DATA_COVERAGE_LABELS.items()
        },
        **{
            f"data_coverage_reason.{key}": value
            for key, value in MONTH_DATA_COVERAGE_REASON_LABELS.items()
        },
    }


def flow_labels() -> dict[str, str]:
    return {
        **common_labels(),
        **{f"flow_row.{key}": value for key, value in FLOW_ROW_LABELS.items()},
        **{f"flow_section.{key}": value for key, value in FLOW_SECTION_LABELS.items()},
        **{f"field.{key}": value for key, value in MONTHLY_FLOW_FIELD_LABELS.items()},
        **{
            f"adjustability_source.{key}": value
            for key, value in ADJUSTABILITY_SOURCE_LABELS.items()
        },
    }


def axis_labels() -> dict[str, str]:
    return {
        **{
            f"adjustability.{key}": value for key, value in ADJUSTABILITY_LABELS.items()
        },
        **{f"payment_form.{key}": value for key, value in PAYMENT_FORM_LABELS.items()},
        **{
            f"commitment_kind.{key}": value
            for key, value in COMMITMENT_KIND_LABELS.items()
        },
    }


def spend_basis_labels() -> dict[str, str]:
    return {
        **{f"one_off.{key}": label for key, label in ONE_OFF_MODE_LABELS.items()},
        **{f"spend_scope.{key}": label for key, label in SPEND_SCOPE_LABELS.items()},
    }


FLOW_ASSUMPTIONS = [
    "값은 거래 기준일까지 가져온 기록이며 오늘의 잔액이나 실시간 값이 아니다.",
    "진행월은 부분 기록이다. 비율 지표(현금 잔여율)는 마감월에만 낸다.",
    "조정 가능성 미정 지출은 보호·조정 가능 어느 쪽에도 넣지 않고 따로 센다.",
]


# --------------------------------------------------------------------------
# Wrapped screen payloads.
# --------------------------------------------------------------------------


async def read_one_off_events(db_session: AsyncSession) -> ReadOneOffEventsResponse:
    as_of = await load_as_of(db_session)
    state, reasons = resolve_status(as_of=as_of, scope=None, classification=None)
    return ReadOneOffEventsResponse(
        surface="one_off_events",
        surface_label="일회성 지출",
        questions=["Q1", "Q3"],
        status=state,
        status_label=STATUS_LABELS[state],
        status_reasons=reasons,
        as_of=read_as_of(as_of),
        basis=ReadBasis(
            definition="one_off_events.v1",
            scope="사람이 지정한 일회성 지출 묶음의 직접 소속 개수와 게시월 귀속 금액.",
            rules={
                "direct_membership": "one_off_event_members의 현재 직접 소속. 비활성·약정 전환 소속도 개수에 포함.",
                "amount_attribution": "vw_metric_flow_lines의 유효 KRW 비약정 지출 순액. 확정 배분 환불은 원구매 묶음, 환불 잔액은 환불 자체의 묶음을 따름.",
            },
            field_scopes={
                "items[].counted_total": "게시월 귀속 금액 전체의 합",
                "items[].periods": "게시월별 일회성 순지출",
                "items[].first_date": "직접 소속 거래의 최초 날짜",
                "items[].last_date": "직접 소속 거래의 마지막 날짜",
            },
        ),
        labels={
            **common_labels(),
            "field.counted_total": "일회성 합계",
            "field.direct_member_count": "직접 소속 거래 수",
        },
        data=ReadOneOffEventsData(items=await list_events(db_session)),
    )


async def read_monthly_flow(
    db_session: AsyncSession, *, start_period: str | None, end_period: str | None
) -> ReadMonthlyFlowResponse:
    flow = await get_monthly_flow(
        db_session, start_period=start_period, end_period=end_period
    )
    as_of = flow.contract.as_of
    scope = build_period_scope(
        as_of=as_of,
        summaries=await load_period_summaries(
            db_session, start_period=start_period, end_period=end_period
        ),
        start_period=start_period,
        end_period=end_period,
    )
    classification = scope_classification(scope)
    state, reasons = resolve_status(
        as_of=as_of,
        scope=scope,
        classification=classification,
        non_krw_count=flow.contract.non_krw_transaction_count,
    )
    return ReadMonthlyFlowResponse(
        surface="monthly_flow",
        surface_label="월 흐름표",
        questions=["Q1"],
        status=state,
        status_label=STATUS_LABELS[state],
        status_reasons=reasons,
        as_of=read_as_of(as_of),
        period_scope=scope,
        classification=classification,
        basis=basis_from_contract(flow.contract, FLOW_ASSUMPTIONS),
        labels=flow_labels(),
        data=ReadMonthlyFlowData(items=flow.items),
    )


async def read_spend_cube(
    db_session: AsyncSession,
    *,
    start_period: str | None,
    end_period: str | None,
    group_by: list[str],
    filters: dict[str, str],
    limit: int,
    one_off: OneOffMode = "include",
    spend_scope: SpendScope = "total",
) -> ReadSpendCubeResponse:
    cube = await get_spend_cube(
        db_session,
        start_period=start_period,
        end_period=end_period,
        group_by=group_by,
        filters=filters,
        limit=limit,
        one_off=one_off,
        spend_scope=spend_scope,
    )
    rows = cube.rows
    total_group_count = cube.total_group_count
    as_of = cube.contract.as_of
    scope = build_period_scope(
        as_of=as_of,
        summaries=await load_period_summaries(
            db_session, start_period=start_period, end_period=end_period
        ),
        start_period=start_period,
        end_period=end_period,
    )
    cube_conditions = spend_cube_line_conditions(
        start_period=start_period,
        end_period=end_period,
        filters=filters,
        one_off=one_off,
        spend_scope=spend_scope,
    )
    classification = classification_from_completeness(
        int(cube.contract.adjustability_undecided_total or 0),
        cube.total_amount,
        await load_completeness(db_session, cube_conditions),
    )
    undecided_periods: list[str] | None = None
    if not classification.complete:
        lines = FLOW_LINES_VIEW
        undecided_periods = list(
            await db_session.scalars(
                select(lines.c.period)
                .where(
                    lines.c.type == EXPENSE,
                    lines.c.adjustability == "undecided",
                    *cube_conditions,
                )
                .distinct()
                .order_by(lines.c.period.asc())
            )
        )
    state, reasons = resolve_status(
        as_of=as_of,
        scope=scope,
        classification=classification,
        non_krw_count=cube.contract.non_krw_transaction_count,
        undecided_periods=undecided_periods,
    )
    return ReadSpendCubeResponse(
        surface="spend_cube",
        surface_label="지출 큐브 질의",
        questions=["Q1", "Q3"],
        status=state,
        status_label=STATUS_LABELS[state],
        status_reasons=reasons,
        as_of=read_as_of(as_of),
        period_scope=scope,
        classification=classification,
        basis=basis_from_contract(
            cube.contract,
            [
                *FLOW_ASSUMPTIONS,
                "같은 거래처라도 카테고리가 다르면 다른 칸으로 센다.",
                "필터는 값이 정확히 같은 칸만 고른다. 빈 카테고리는 빈 문자열을 쓰며 '미분류'라는 실제 값은 별개다.",
            ],
        ),
        labels={**flow_labels(), **axis_labels(), **spend_basis_labels()},
        data=ReadSpendCubeData(
            group_by=cube.group_by,
            filters=filters,
            one_off=cube.one_off,
            spend_scope=cube.spend_scope,
            total_amount=cube.total_amount,
            row_count=len(rows),
            truncated=total_group_count > len(rows),
            rows=rows,
            total_group_count=total_group_count,
            returned_count=len(rows),
        ),
    )


async def load_single_period_scope(
    db_session: AsyncSession,
    *,
    as_of: MetricAsOf,
    period: str | None,
) -> ReadPeriodScope:
    if period is None:
        return ReadPeriodScope(start_period=None, end_period=None, periods=[])
    return build_period_scope(
        as_of=as_of,
        summaries=await load_period_summaries(
            db_session, start_period=period, end_period=period
        ),
        start_period=period,
        end_period=period,
    )


COMPARISON_ASSUMPTIONS = [
    "기준값은 최근 마감월(기본 6개월) 월별 금액의 중앙값이다. 자료 없는 달은 0원으로 세지 않는다.",
    "진행월 대상은 같은 경과일까지의 누적끼리 비교하고 비율·전월 전체 대비 증감을 내지 않는다.",
    "변화 목록은 증감률이 아니라 금액 기여 절댓값 순이다.",
]
PREVIOUS_MONTH_ASSUMPTIONS = [
    "기준값은 대상 월 바로 앞의 마감월 한 달 금액이다(baseline=previous_month). 그 달이 "
    "자료 시작 전·월중 시작 첫 달·기준 구간 시작일 전·거래 0건이면 기준값을 채우지 않고 "
    "null로 둔다(comparison.baseline_unavailable_reason).",
    "진행월 대상은 같은 경과일까지의 누적끼리 비교하고 비율·전월 전체 대비 증감을 내지 않는다.",
    "변화 목록은 증감률이 아니라 금액 기여 절댓값 순이다.",
]
BASELINE_RULES = {
    "median_of_recent_closed_months": (
        "baseline=median_of_recent_closed_months(기본): 대상 월 앞의 최근 마감월(기본 6개) "
        "월별 금액 중앙값. 자료 없는 달은 건너뛰고, 월중 시작 첫 달(first_full_period "
        "이전)과 기준 구간 시작일 전 달은 쓰지 않는다."
    ),
    "previous_month": (
        "baseline=previous_month: 대상 월 바로 앞의 마감월 한 달. 같은 비교 계약 규칙"
        "(월중 시작 첫 달·기준 구간 시작일 전·거래 0건 달은 쓰지 않음, 진행월 대상은 같은 "
        "경과일)을 따르고, 쓸 수 없으면 기준값을 null로 둔다."
    ),
}
ADDITIVITY_RULES = {
    "median_of_recent_closed_months": (
        "항목은 각 항목 자신의 기준값(그 항목 월별 금액의 중앙값)에 대한 변화이며 전체 "
        "변화의 분해가 아니다. 중앙값은 더해지지 않고 annual_like 항목은 12개월 창 "
        "목록으로 빠지므로 sum_item_changes가 change_total과 다를 수 있다(non_additive_gap)."
    ),
    "previous_month": (
        "기준이 직전 마감월 한 달이라 항목별 변화가 더해진다: items에는 annual_like 항목도 "
        "월 단위로 함께 들어가고 sum_item_changes = change_total, non_additive_gap = 0이다. "
        "twelve_month_items는 기준 선택과 무관한 12개월 창 보기 그대로다."
    ),
}


def comparison_basis_for(
    contract: MetricContract, baseline: str, *, contributions: bool = False
) -> ReadBasis:
    assumptions = (
        PREVIOUS_MONTH_ASSUMPTIONS
        if baseline == "previous_month"
        else COMPARISON_ASSUMPTIONS
    )
    basis = basis_from_contract(contract, [*FLOW_ASSUMPTIONS, *assumptions])
    basis.rules["baseline"] = BASELINE_RULES[baseline]
    if contributions:
        basis.rules["contributions_additivity"] = ADDITIVITY_RULES[baseline]
    return basis


async def read_comparison(
    db_session: AsyncSession,
    *,
    period: str | None,
    baseline: str = "median_of_recent_closed_months",
) -> ReadComparisonResponse:
    result = await get_monthly_flow_comparison(
        db_session,
        period=period,
        baseline=baseline,  # type: ignore[arg-type]
    )
    as_of = result.contract.as_of
    target = result.comparison.target_period or period
    scope = await load_single_period_scope(
        db_session,
        as_of=as_of,
        period=target,
    )
    classification = (
        scope_classification(scope) if scope.periods else classification_state(0, 0)
    )
    state, reasons = resolve_status(
        as_of=as_of,
        scope=scope,
        classification=classification,
        non_krw_count=result.contract.non_krw_transaction_count,
    )
    return ReadComparisonResponse(
        surface="comparison_monthly_flow",
        surface_label="월 흐름표 비교",
        questions=["Q1", "Q2"],
        status=state,
        status_label=STATUS_LABELS[state],
        status_reasons=reasons,
        as_of=read_as_of(as_of),
        period_scope=scope,
        classification=classification,
        basis=comparison_basis_for(result.contract, baseline),
        labels=flow_labels(),
        data=ReadComparisonData(
            comparison=result.comparison,
            measures=result.measures,
            residual_rate=result.residual_rate,
        ),
    )


def contribution_list_summary(
    items: list[ContributionItem], *, limit: int, requested: bool
) -> tuple[list[ContributionItem], ContributionListSummary]:
    returned = items[:limit] if requested else []
    rest = items[len(returned) :]

    def change_sum(values: list[ContributionItem]) -> int:
        return sum(item.change_amount or 0 for item in values)

    def target_sum(values: list[ContributionItem]) -> int:
        return sum(item.target_amount for item in values)

    return returned, ContributionListSummary(
        requested=requested,
        total_count=len(items),
        returned_count=len(returned),
        truncated=requested and len(items) > limit,
        returned_change_amount_sum=change_sum(returned),
        not_returned_change_amount_sum=change_sum(rest),
        returned_target_amount_sum=target_sum(returned),
        not_returned_target_amount_sum=target_sum(rest),
        items_without_change_count=sum(
            1 for item in items if item.change_amount is None
        ),
    )


async def read_contributions(
    db_session: AsyncSession,
    *,
    period: str | None,
    adjustability: ComparisonAdjustabilityView,
    level: str,
    category: str | None,
    limit: int,
    baseline: str = "median_of_recent_closed_months",
    partial_month: PartialMonthMode = "same_elapsed_days",
    lists: str = "both",
    one_off: OneOffMode = "exclude",
    spend_scope: SpendScope = "total",
) -> ReadContributionsResponse:
    result = await get_change_contributions(
        db_session,
        period=period,
        adjustability=adjustability,
        level=level,  # type: ignore[arg-type]
        category=category,
        limit=None,
        partial_month=partial_month,
        baseline=baseline,  # type: ignore[arg-type]
        one_off=one_off,
        spend_scope=spend_scope,
    )
    items, items_summary = contribution_list_summary(
        result.items, limit=limit, requested=lists in ("both", "monthly")
    )
    twelve_items, twelve_summary = contribution_list_summary(
        result.twelve_month_items,
        limit=limit,
        requested=lists in ("both", "twelve_month"),
    )
    sum_item_changes = (
        sum(item.change_amount or 0 for item in result.items)
        if result.change_total is not None
        else None
    )
    as_of = result.contract.as_of
    target = result.comparison.target_period or period
    scope = await load_single_period_scope(
        db_session,
        as_of=as_of,
        period=target,
    )
    classification = classification_state(0, 0)
    if result.target_total is not None:
        classification = classification_from_completeness(
            result.contract.adjustability_undecided_total or 0,
            result.target_total,
            await load_completeness(
                db_session,
                [
                    *line_date_filters(
                        start_date=result.comparison.target_start_date,
                        end_date=result.comparison.target_end_date,
                    ),
                    *contribution_line_conditions(
                        adjustability=adjustability,
                        category=category,
                        one_off=one_off,
                        spend_scope=spend_scope,
                    ),
                ],
            ),
        )
    state, reasons = resolve_status(
        as_of=as_of,
        scope=scope,
        classification=classification,
        non_krw_count=result.contract.non_krw_transaction_count,
    )
    basis = comparison_basis_for(result.contract, baseline, contributions=True)
    if result.comparison.partial_month_handling == "baseline_full_month":
        basis.rules["baseline"] = (
            PREVIOUS_MONTH_ASSUMPTIONS[0] + " 기준 월은 말일까지 포함한다."
        )
        basis.assumptions = [
            *FLOW_ASSUMPTIONS,
            PREVIOUS_MONTH_ASSUMPTIONS[0],
            result.comparison.partial_month_note,
            PREVIOUS_MONTH_ASSUMPTIONS[-1],
        ]
    return ReadContributionsResponse(
        surface="comparison_contributions",
        surface_label="변화 기여",
        questions=["Q2", "Q3"],
        status=state,
        status_label=STATUS_LABELS[state],
        status_reasons=reasons,
        as_of=read_as_of(as_of),
        period_scope=scope,
        classification=classification,
        basis=basis,
        labels={**flow_labels(), **axis_labels(), **spend_basis_labels()},
        data=ReadContributionsData(
            comparison=result.comparison,
            one_off=result.one_off,
            adjustability=result.adjustability,
            spend_scope=result.spend_scope,
            level=result.level,
            category=result.category,
            ordering=result.ordering,
            target_total=result.target_total,
            baseline_total=result.baseline_total,
            change_total=result.change_total,
            items=items,
            twelve_month_window=result.twelve_month_window,
            twelve_month_items=twelve_items,
            lists=lists,  # type: ignore[arg-type]
            items_summary=items_summary,
            twelve_month_items_summary=twelve_summary,
            sum_item_changes=sum_item_changes,
            non_additive_gap=(
                result.change_total - sum_item_changes
                if result.change_total is not None and sum_item_changes is not None
                else None
            ),
        ),
    )


# --------------------------------------------------------------------------
# Data status (Q6).
# --------------------------------------------------------------------------


async def _classification_counts(db_session: AsyncSession) -> dict[str, int]:
    lines = FLOW_LINES_VIEW
    is_expense = lines.c.type == EXPENSE
    uncategorized = uncategorized_expense_line(lines)
    row = (
        await db_session.execute(
            select(
                func.count(
                    func.distinct(
                        case(
                            (
                                lines.c.adjustability == "undecided",
                                lines.c.transaction_id,
                            )
                        )
                    )
                ).label("undecided_count"),
                func.coalesce(
                    func.sum(case((uncategorized, -lines.c.amount), else_=0)), 0
                ).label("uncategorized_total"),
                func.count(
                    func.distinct(case((uncategorized, lines.c.transaction_id)))
                ).label("uncategorized_count"),
                func.count(
                    func.distinct(
                        case(
                            (
                                lines.c.mapping_note == "installment_link_unconfirmed",
                                lines.c.transaction_id,
                            )
                        )
                    )
                ).label("installment_unconfirmed_count"),
            ).where(is_expense)
        )
    ).one()
    commitments = RecurringCommitment
    commitment_row = (
        await db_session.execute(
            select(
                func.count(case((commitments.cycle.is_(None), 1))).label("no_cycle"),
                func.count(case((commitments.adjustability.is_(None), 1))).label(
                    "no_adjustability"
                ),
            )
        )
    ).one()
    return {
        "undecided_count": int(row.undecided_count or 0),
        "uncategorized_total": int(row.uncategorized_total or 0),
        "uncategorized_count": int(row.uncategorized_count or 0),
        "installment_unconfirmed_count": int(row.installment_unconfirmed_count or 0),
        "commitments_without_cycle": int(commitment_row.no_cycle or 0),
        "commitments_without_adjustability": int(commitment_row.no_adjustability or 0),
    }


def _lag_days(transaction_as_of: date | None, snapshot: date | None) -> int | None:
    if transaction_as_of is None or snapshot is None:
        return None
    return (transaction_as_of - snapshot).days


async def read_data_status(db_session: AsyncSession) -> ReadDataStatusResponse:
    base = await get_metric_data_status(db_session)
    as_of = base.as_of
    summaries = await load_period_summaries(db_session)
    scope = build_period_scope(
        as_of=as_of, summaries=summaries, start_period=None, end_period=None
    )
    counts = await _classification_counts(db_session)
    measures = await load_completeness(db_session)
    classification = classification_from_completeness(
        base.adjustability_undecided_total, base.total_outflow, measures
    )
    missing_attributes = (
        counts["commitments_without_cycle"]
        + counts["commitments_without_adjustability"]
    )
    extra = (
        [
            _reason(
                "commitment_attributes_missing",
                detail=missing_attributes_detail(
                    cycle=counts["commitments_without_cycle"],
                    adjustability=counts["commitments_without_adjustability"],
                ),
            )
        ]
        if missing_attributes and as_of.transaction_as_of is not None
        else None
    )
    state, reasons = resolve_status(
        as_of=as_of,
        scope=scope,
        classification=classification,
        non_krw_count=base.non_krw_transaction_count,
        extra_incomplete=extra,
    )
    snapshot_values = as_of.snapshot_as_of.model_dump()
    bounds = imported_bounds(as_of)
    share = classification.adjustability_undecided_share
    gross_share = classification.adjustability_undecided_gross_share
    return ReadDataStatusResponse(
        surface="data_status",
        surface_label="자료 현황",
        questions=["Q6"],
        status=state,
        status_label=STATUS_LABELS[state],
        status_reasons=reasons,
        as_of=read_as_of(as_of),
        period_scope=scope,
        classification=classification,
        basis=ReadBasis(
            definition="data_status.v1",
            scope=(
                "자료 현황: 거래 기준일과 종류별 스냅샷 기준일, 마감월·진행월, 가져온 "
                "기간 안의 거래 0건 달, 금액 기준 분류 완성도"
            ),
            rules={
                "coverage": (
                    "가져온 기간은 첫 유효 거래가 있는 달부터 거래 기준일이 있는 달까지다. "
                    "그 밖의 달은 not_imported, 그 안에서 유효 거래가 0건인 달은 "
                    "no_transactions다."
                ),
                "snapshot_as_of": "스냅샷 기준일은 종류마다 따로 두고 합치지 않는다.",
                "undecided_share": "미정 비중 = 조정 가능성 미정 지출 ÷ 총지급(금액 기준).",
                "classification_completeness": CLASSIFICATION_COMPLETENESS_RULE,
                "month_data_coverage": MONTH_DATA_COVERAGE_RULE,
            },
            assumptions=[
                "업로드 기록에는 파일이 덮는 기간이 없어서, 가져온 기간은 유효 거래의 첫 날과 "
                "마지막 날로 정한다.",
                "자료가 오래되었는지는 이 표면이 판단하지 않는다. 기준일을 그대로 준다.",
            ],
        ),
        labels={**common_labels(), **axis_labels()},
        data=ReadDataStatusData(
            transaction_coverage={
                "first_transaction_date": (
                    as_of.first_transaction_date.isoformat()
                    if as_of.first_transaction_date
                    else None
                ),
                "transaction_as_of": (
                    as_of.transaction_as_of.isoformat()
                    if as_of.transaction_as_of
                    else None
                ),
                "first_period": bounds[0] if bounds else None,
                "last_period": bounds[1] if bounds else None,
                "imported_period_count": len(scope.periods),
            },
            closed_periods=base.closed_periods,
            in_progress_period=base.in_progress_period,
            snapshots=[
                SnapshotKindStatus(
                    kind=kind,  # type: ignore[arg-type]
                    kind_label=SNAPSHOT_KIND_LABELS[kind],
                    as_of=snapshot_values[kind],
                    days_before_transaction_as_of=_lag_days(
                        as_of.transaction_as_of, snapshot_values[kind]
                    ),
                )
                for kind in SNAPSHOT_KIND_LABELS
            ],
            classification=ClassificationCompleteness(
                adjustability_undecided_total=base.adjustability_undecided_total,
                adjustability_undecided_transaction_count=counts["undecided_count"],
                total_outflow=base.total_outflow,
                adjustability_undecided_share=share,
                adjustability_decided_share=(
                    None if share is None else round(1 - share, 4)
                ),
                adjustability_undecided_gross_total=(
                    classification.adjustability_undecided_gross_total
                ),
                expense_gross_total=classification.expense_gross_total,
                adjustability_undecided_gross_share=gross_share,
                adjustability_decided_gross_share=(
                    None if gross_share is None else round(1 - gross_share, 4)
                ),
                uncategorized_expense_total=counts["uncategorized_total"],
                uncategorized_expense_transaction_count=counts["uncategorized_count"],
                installment_link_unconfirmed_transaction_count=counts[
                    "installment_unconfirmed_count"
                ],
                commitments_without_cycle=counts["commitments_without_cycle"],
                commitments_without_adjustability=counts[
                    "commitments_without_adjustability"
                ],
            ),
            coverage_gaps=[
                CoverageGap(period=item.period)
                for item in scope.periods
                if item.status == "no_transactions"
            ],
            periods=scope.periods,
            excluded_currency=base.excluded_currency,
            non_krw_transaction_count=base.non_krw_transaction_count,
            month_end_forecast=dict(MONTH_END_FORECAST_LOCATION),
        ),
    )


def question_labels() -> dict[str, str]:
    return dict(QUESTION_LABELS)


async def read_month_projection(
    db_session: AsyncSession, *, reference_date: date | None = None
) -> ReadMonthProjectionResponse:
    """Wrap the single T064 calculation; do not recompute projection values."""
    from app.services.monthly_projection_service import (
        get_monthly_projection,
        resolve_projection_reference_date,
    )

    if reference_date is None:
        reference_date, as_of_basis = await resolve_projection_reference_date(
            db_session
        )
    else:
        as_of_basis = "requested_date"
    projection = await get_monthly_projection(
        db_session, reference_date=reference_date, as_of_basis=as_of_basis
    )
    contract = await build_flow_contract(
        db_session,
        definition="monthly_projection (T064)",
        scope="거래 기준일까지의 관측과 같은 달 남은 기간의 가정. 월말을 넘는 전망은 없다.",
        start_date=reference_date.replace(day=1),
        end_date=reference_date,
    )
    as_of = contract.as_of
    period = period_of(reference_date)
    scope = await load_single_period_scope(
        db_session,
        as_of=as_of,
        period=period,
    )
    classification = scope_classification(scope)
    state, reasons = resolve_status(
        as_of=as_of,
        scope=scope,
        classification=classification,
        non_krw_count=contract.non_krw_transaction_count,
    )
    basis = basis_from_contract(
        contract,
        [
            "전망 기준일은 data.as_of_date다. as_of는 전체 반영 자료의 기준일이다.",
            "data.completeness.full_projection_available이 false면 전체 전망이 아니다. "
            "amount_scope와 left_out을 함께 읽는다.",
            *projection.limitations,
        ],
    )
    basis.rules["projection_ratio_units"] = (
        "기존 전망 객체의 remaining_expense_adjustability.undecided_share_pct는 "
        "백분율(0–100)이다. 봉투의 classification과 period_scope 비중은 0–1이다."
    )
    return ReadMonthProjectionResponse(
        surface="month_end_projection",
        surface_label="진행월 월말 순현금흐름 전망",
        questions=[],
        status=state,
        status_label=STATUS_LABELS[state],
        status_reasons=reasons,
        as_of=ReadProjectionAsOf(**as_of.model_dump()),
        period_scope=scope,
        classification=classification,
        basis=basis,
        labels={
            **common_labels(),
            **{
                f"confidence.{key}": label
                for key, label in {
                    "high": "높음",
                    "medium": "보통",
                    "low": "낮음",
                    "unavailable": "낼 수 없음",
                }.items()
            },
            **{
                f"income_status.{key}": label
                for key, label in {
                    "expected": "들어올 예정",
                    "received": "들어옴",
                    "partial": "일부 들어옴",
                    "late": "예정일 지남",
                    "stopped": "중단",
                    "uncertain": "확인 필요",
                }.items()
            },
            **{
                f"source_status.{key}": label
                for key, label in {
                    "expected": "남은 지급 가정",
                    "observed": "관측됨",
                    "review": "확인 필요",
                }.items()
            },
            **{
                f"component.{key}": label
                for key, label in {
                    "income_source": "수입 출처",
                    "loan": "대출 원리금",
                    "installment": "할부 회차",
                    "recurring": "정기 지급",
                    "variable": "그 밖의 지출",
                }.items()
            },
            **{
                f"cycle_anchor.{key}": label
                for key, label in {
                    "calendar_month": "달력 월",
                    "month_end": "월말 지급 주기",
                    "month_start": "월초 지급 주기",
                }.items()
            },
            **{
                f"cycle.{key}": label
                for key, label in {
                    "monthly": "매월",
                    "yearly": "매년",
                    "n_times": "정해진 회차",
                }.items()
            },
            **{
                f"match_method.{key}": label
                for key, label in {
                    "loan_link": "대출 계좌 연결",
                    "loan_merchant_rule_unconfirmed": "등록된 거래처 규칙 · 연결 미확인",
                    "loan_link_and_merchant_rule": "대출 연결과 등록된 거래처 규칙",
                    "no_repayment_this_month": "이번 달 관측 상환 없음",
                }.items()
            },
            **{
                f"unavailable_reason.{key}": label
                for key, label in {
                    "no_data": "자료 없는 달이 있음",
                    "data_start": "자료 시작 전",
                    "baseline_start_date": "기준 구간 시작일 전",
                }.items()
            },
            "transaction_as_of_basis.max_effective_transaction_date": "유효 거래의 마지막 날짜",
            "as_of_basis.transaction_as_of": "거래 기준일",
            "as_of_basis.requested_date": "요청한 날짜",
            "as_of_basis.today_no_data": "자료가 없어 오늘 날짜",
            "amount_scope.all_known_components": "알려진 모든 구성 요소",
            "amount_scope.known_components": "반영 가능한 구성 요소만",
            "amount_scope.none": "전망 금액 없음",
        },
        data=projection,
    )
