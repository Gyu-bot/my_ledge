"""Post-hoc review list for the agent read surface (T060, plan 3.3).

One list that unifies the purchase-level review candidates (served today as
``purchase-gate-candidates`` and its alias ``spending-review-candidates``) and
the category spending anomalies. Every item states which detector listed it
and why, using the detectors' own codes, sentences, and thresholds. No new
score is computed; risk/priority/confidence labels and friction suggestions
of the old candidates are not carried over (they read as advice).
"""

import calendar
from datetime import date

from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.analytics import PurchaseGateCandidateItem, SpendingAnomalyItem
from app.schemas.metrics import MONTH_DATA_COVERAGE_RULE
from app.schemas.read_surface import (
    REVIEW_GROUP_LABELS,
    REVIEW_REASON_LABELS,
    REVIEW_SOURCE_LABELS,
    REVIEW_SUBJECT_LABELS,
    STATUS_LABELS,
    ReadBasis,
    ReadReviewItemsData,
    ReadReviewItemsResponse,
    ReviewGroup,
    ReviewGroupCode,
    ReviewItem,
    ReviewListedBecause,
)
from app.services.analytics_service import (
    get_purchase_gate_candidates,
    get_spending_anomalies,
)
from app.services.metrics_service import load_as_of
from app.services.comparison_service import (
    resolve_comparison_window,
    build_comparison_basis,
)
from app.services.read_commitments_service import default_period
from app.services.read_surface_service import (
    common_labels,
    load_single_period_scope,
    read_as_of,
    resolve_status,
    scope_classification,
)
from app.services.transaction_axes_service import load_transaction_axes
from app.services.settings_service import (
    get_analytics_settings,
)

ALL_ITEMS = 100_000


def _scalar_signals(values: dict[str, object]) -> dict[str, int | float | str | bool]:
    return {
        key: value
        for key, value in values.items()
        if isinstance(value, (int, float, str, bool))
    }


_GROUP_DESCRIPTIONS: dict[ReviewGroupCode, str] = {
    "possible_cancellation": "취소로 보이는 거래가 있어 확인할 구매입니다.",
    "one_time_large": "기준 기간에 없던 거래처에서 큰 금액을 썼습니다.",
    "large_amount": "한 번에 쓴 금액이 큰 지출 기준을 넘었습니다.",
    "merchant_increase": "해당 거래처에서 쓴 금액이 기준보다 많습니다.",
    "new_merchant": "기준 기간에 구매 기록이 없던 거래처입니다.",
    "category_change": "카테고리별 지출이 기준과 크게 달라진 거래나 월입니다.",
}


def _purchase_group(reasons: list[ReviewListedBecause]) -> ReviewGroupCode:
    codes = {reason.code for reason in reasons}
    if "possible_cancellation" in codes:
        return "possible_cancellation"
    if "large_oneoff" in codes:
        return "one_time_large" if "new_merchant" in codes else "large_amount"
    if "merchant_spike" in codes:
        return "merchant_increase"
    if "new_merchant" in codes:
        return "new_merchant"
    return "category_change"


def _groups(items: list[ReviewItem]) -> list[ReviewGroup]:
    groups = []
    for code, label in REVIEW_GROUP_LABELS.items():
        members = [item for item in items if item.review_group == code]
        if not members:
            continue
        purchases = [item for item in members if item.subject == "transaction"]
        groups.append(
            ReviewGroup(
                code=code,
                label=label,
                description=_GROUP_DESCRIPTIONS[code],
                item_count=len(members),
                transaction_count=len(purchases),
                pending_count=sum(
                    item.review_status == "pending" for item in purchases
                ),
                transaction_amount_total=sum(item.amount for item in purchases)
                if purchases
                else None,
            )
        )
    return groups


def _purchase_item(candidate: PurchaseGateCandidateItem) -> ReviewItem:
    listed: list[ReviewListedBecause] = []
    aligned = len(candidate.reasons) == len(candidate.candidate_types)
    for index, code in enumerate(candidate.candidate_types):
        listed.append(
            ReviewListedBecause(
                source="purchase_review_candidate",
                source_label=REVIEW_SOURCE_LABELS["purchase_review_candidate"],
                code=code,
                code_label=REVIEW_REASON_LABELS.get(code, code),
                detail=candidate.reasons[index] if aligned else None,
                signals=_scalar_signals(candidate.signals),
            )
        )
    if candidate.possible_cancellation:
        listed.append(
            ReviewListedBecause(
                source="purchase_review_candidate",
                source_label=REVIEW_SOURCE_LABELS["purchase_review_candidate"],
                code="possible_cancellation",
                code_label=REVIEW_REASON_LABELS["possible_cancellation"],
                detail=candidate.reasons[0] if candidate.reasons else None,
                signals={
                    "cancellation_evidence_transaction_ids": ",".join(
                        str(value)
                        for value in candidate.cancellation_evidence_transaction_ids
                    )
                },
            )
        )
    group = _purchase_group(listed)
    return ReviewItem(
        review_group=group,
        review_group_label=REVIEW_GROUP_LABELS[group],
        subject="transaction",
        subject_label=REVIEW_SUBJECT_LABELS["transaction"],
        period=candidate.date.strftime("%Y-%m"),
        date=candidate.date,
        transaction_id=candidate.transaction_id,
        category=candidate.category,
        merchant=candidate.merchant,
        amount=candidate.amount,
        review_status=candidate.review_status,
        listed_because=listed,
    )


def _anomaly_item(
    anomaly: SpendingAnomalyItem, *, threshold: float, min_delta: int
) -> ReviewItem:
    code = (
        "category_increase" if anomaly.direction == "increase" else "category_decrease"
    )
    return ReviewItem(
        review_group="category_change",
        review_group_label=REVIEW_GROUP_LABELS["category_change"],
        subject="category_month",
        subject_label=REVIEW_SUBJECT_LABELS["category_month"],
        period=anomaly.period,
        category=anomaly.category,
        amount=anomaly.amount,
        baseline_amount=anomaly.baseline_avg,
        change_amount=anomaly.amount - anomaly.baseline_avg,
        listed_because=[
            ReviewListedBecause(
                source="spending_anomaly",
                source_label=REVIEW_SOURCE_LABELS["spending_anomaly"],
                code=code,
                code_label=REVIEW_REASON_LABELS[code],
                detail=anomaly.reason,
                signals={
                    "anomaly_score": anomaly.anomaly_score,
                    "anomaly_threshold": threshold,
                    "min_delta_amount": min_delta,
                    "baseline_quality": anomaly.baseline_quality,
                    **(
                        {"delta_pct": anomaly.delta_pct}
                        if anomaly.delta_pct is not None
                        else {}
                    ),
                },
            )
        ],
    )


async def read_review_items(
    db_session: AsyncSession, *, period: str | None, limit: int
) -> ReadReviewItemsResponse:
    as_of = await load_as_of(db_session)
    target = period or default_period(as_of)
    scope = await load_single_period_scope(db_session, as_of=as_of, period=target)
    period_state = scope.periods[0] if scope.periods else None
    items: list[ReviewItem] = []
    window = None
    if (
        target is not None
        and as_of.transaction_as_of is not None
        and target <= as_of.transaction_as_of.strftime("%Y-%m")
    ):
        window = await resolve_comparison_window(db_session, target_period=target)
    comparison = build_comparison_basis(window) if window is not None else None
    start_date = end_date = None
    if (
        target is not None
        and period_state is not None
        and period_state.coverage == "imported"
        and period_state.transaction_count > 0
        and as_of.transaction_as_of is not None
        and window is not None
    ):
        start_date = date.fromisoformat(f"{target}-01")
        month_end = start_date.replace(
            day=calendar.monthrange(start_date.year, start_date.month)[1]
        )
        end_date = min(month_end, as_of.transaction_as_of)
        settings = await get_analytics_settings(db_session)
        candidates = await get_purchase_gate_candidates(
            db_session,
            start_date=start_date,
            end_date=end_date,
            settings=settings.effective.purchase_gate,
            comparison_window=window,
            per_page=ALL_ITEMS,
        )
        anomaly_settings = settings.effective.spending_anomalies
        anomalies = await get_spending_anomalies(
            db_session,
            end_date=end_date,
            comparison_window=window,
            baseline_months=window.baseline_months_requested,
            anomaly_threshold=anomaly_settings.anomaly_threshold,
            min_delta_amount=anomaly_settings.min_delta_amount,
            per_page=ALL_ITEMS,
        )
        transaction_items = sorted(
            (_purchase_item(candidate) for candidate in candidates.items),
            key=lambda item: (-item.amount, item.transaction_id or 0),
        )
        category_items = sorted(
            (
                _anomaly_item(
                    anomaly,
                    threshold=anomaly_settings.anomaly_threshold,
                    min_delta=anomaly_settings.min_delta_amount,
                )
                for anomaly in anomalies.items
            ),
            key=lambda item: (-abs(item.change_amount or 0), item.category),
        )
        axes = await load_transaction_axes(
            db_session,
            [item.transaction_id for item in transaction_items if item.transaction_id],
        )
        transaction_items = [
            item.model_copy(update={"axes": axes.get(item.transaction_id or 0)})
            for item in transaction_items
        ]
        items = [*transaction_items, *category_items]
    classification = scope_classification(scope) if scope.periods else None
    state, reasons = resolve_status(
        as_of=as_of, scope=scope, classification=classification
    )
    return ReadReviewItemsResponse(
        surface="review_items",
        surface_label="사후 검토할 거래",
        questions=["Q2", "Q3"],
        status=state,
        status_label=STATUS_LABELS[state],
        status_reasons=reasons,
        as_of=read_as_of(as_of),
        period_scope=scope,
        classification=classification,
        basis=ReadBasis(
            definition="review_items.v1",
            scope=(
                "사후 검토 목록: 선택한 달의 구매 단위 검토 후보와 카테고리 지출 변화를 "
                "한 목록으로. 각 항목은 어느 검출기가 왜 올렸는지를 밝힌다."
            ),
            rules={
                "month_data_coverage": MONTH_DATA_COVERAGE_RULE,
                "sources": (
                    "purchase_review_candidate: 기존 구매 단위 후보 검출기(큰 일회성 지출, "
                    "처음 등장한 거래처, 거래처·카테고리 급증). 구매 순액은 뷰에서 읽고, "
                    "기준은 comparison의 마감월 중앙값·같은 경과일을 쓴다. "
                    "spending_anomaly: 게시월 흐름 줄 기준으로 유효 일회성을 뺀 카테고리 지출 변화."
                ),
                "purchase_amounts": (
                    "vw_metric_transactions.purchase_net_amount의 양수 구매 순액(-purchase_net_amount). "
                    "수시·조정 가능 KRW 구매만 포함하며 확정 환불은 원구매에 차감한다. "
                    "일회성 소속 구매는 후보와 거래처·카테고리의 대상·기준 합계에서 제외한다. "
                    "현금흐름의 게시월 지출과 다르다. 자료 있는 기준월의 구매 없음은 0원, "
                    "자료 없는 달·월중 시작 첫 달은 제외한다. 신규 거래처도 같은 기준월 창에서 판단한다. "
                    "연간성 지출의 12개월 비교는 /read/comparison/contributions의 twelve_month_items에서 읽는다. "
                    "개별 구매의 급증 검출은 월별 구매 순액 기준이다. "
                    "new_merchant_lookback_months 신호는 기존 설정값으로 보존하며, 실제 신규 거래처 판단 기간은 comparison을 따른다."
                ),
                "ordering": (
                    "거래 항목을 먼저 금액이 큰 순으로, 그다음 카테고리·월 항목을 기준값 대비 "
                    "금액 차이의 절댓값 순으로 둔다. 새 점수로 정렬하지 않는다."
                ),
                "dropped_fields": (
                    "기존 후보의 risk_level, review_priority, confidence, "
                    "future_friction_suggestion은 조언으로 읽힐 수 있어 싣지 않는다."
                ),
            },
            assumptions=[
                "목록은 이미 일어난 거래의 사후 검토용이다. 구매 전 판단이 아니다.",
                "구매 단위 후보 검출기는 지급 형태가 수시이고 조정 가능성이 "
                "'조정 가능'인 거래만 본다(vw_transaction_nature). 조정 가능성이 "
                "미정인 거래는 후보에 들어가지 않는다.",
                "검출기 임계값은 분석 설정의 현재 값이고 기준 기간은 comparison을 따른다.",
            ],
        ),
        labels={
            **common_labels(),
            **{f"review_source.{k}": v for k, v in REVIEW_SOURCE_LABELS.items()},
            **{f"review_subject.{k}": v for k, v in REVIEW_SUBJECT_LABELS.items()},
            **{f"review_group.{k}": v for k, v in REVIEW_GROUP_LABELS.items()},
            **{f"review_reason.{k}": v for k, v in REVIEW_REASON_LABELS.items()},
        },
        data=ReadReviewItemsData(
            period=target,
            start_date=start_date,
            end_date=end_date,
            total=len(items),
            truncated=len(items) > limit,
            groups=_groups(items),
            items=items[:limit],
            comparison=comparison,
        ),
    )
