"""Index of the agent read surface (T060)."""

from app.schemas.read_surface import (
    QUESTION_LABELS,
    STATUS_LABELS,
    ReadSurfaceEntry,
    ReadSurfaceIndexResponse,
    ReadVocabularyMapping,
)
from app.services.metric_views import FLOW_DEFINITION, SPEND_CUBE_DEFINITION
from app.services.projection_accuracy_service import (
    DEFINITION as PROJECTION_ACCURACY_DEFINITION,
)
from app.services.net_worth_service import (
    EMERGENCY_FUND_DEFINITION,
    RECONCILIATION_DEFINITION,
)

READ_PREFIX = "/api/v1/read"

FORMAT_RULES = [
    "금액은 원 단위 정수다. 문자열이나 소수로 주지 않는다.",
    "비중과 비율은 0–1 사이 소수(소수점 4자리)다. 금액 기준 비중이다.",
    "날짜는 ISO 형식(YYYY-MM-DD), 기간은 YYYY-MM이다.",
    "키는 안정된 영어 이름이고, 열거값마다 한국어 이름이 함께 온다: 새 항목은 "
    "같은 줄의 *_label, 화면과 공유하는 payload는 봉투의 labels(키 → 이름).",
    "정의·범위·규칙·가정은 봉투의 basis 하나에만 둔다. 가정은 한국어 문장 목록이다.",
    "status는 ok, classification_incomplete, no_transactions, not_imported 중 하나다. "
    "조회 실패는 HTTP 503과 status=query_failed 본문, 인증 실패는 HTTP 401이다.",
    "스냅샷 기준일은 종류(자산·대출·투자·보험·프로필)마다 따로 주고 합치지 않는다.",
    "예외: signed_ratio_fields에 적은 비율 필드는 부호가 있고 0–1 밖일 수 있다. "
    "분류 완성도는 부호 없는 *_gross_share와 미정 거래 수로 읽는다.",
]
SIGNED_RATIO_FIELDS = {
    "adjustability_undecided_share": (
        "미정 순액 ÷ 총지급. 미정 쪽 환불이 결제보다 크면 음수(classification, "
        "period_scope.periods[], 월 흐름표 items[], data-status classification)."
    ),
    "adjustability_decided_share": "1 − 순액 미정 비중. 1보다 클 수 있다.",
    "residual_rate": "잔여 ÷ 수입. 지출이 수입보다 크면 음수(월 흐름표, 비교 residual_rate).",
    "unexplained_share_of_change": (
        "설명되지 않은 차이 ÷ |순자산 변화|(/metrics/net-worth/*). 부호 있음, 절댓값이 "
        "1을 넘을 수 있음."
    ),
}
VOCABULARY_MAPPING = [
    ReadVocabularyMapping(
        read_surface="status=classification_incomplete",
        net_worth_metrics="status=incomplete_classification",
        meaning="사람이 아직 분류(조정 가능성·이체 목적)를 정하지 않은 금액이 있어 불완전함.",
    ),
    ReadVocabularyMapping(
        read_surface="basis (definition, scope, rules, field_scopes, assumptions)",
        net_worth_metrics="contract (definition, scope, inclusion, field_scopes, as_of)",
        meaning="무엇을 어떤 규칙으로 계산했는지. /read/*는 contract를 basis로 옮겨 싣는다.",
    ),
    ReadVocabularyMapping(
        read_surface="status_reasons[] (code, label, periods, detail)",
        net_worth_metrics="status_reasons[] (한국어 문장)",
        meaning="상태의 이유. /read/*는 코드와 이름, 지표 응답은 문장 목록.",
    ),
]


def build_index() -> ReadSurfaceIndexResponse:
    live = "제공 중"

    def entry(**values: object) -> ReadSurfaceEntry:
        return ReadSurfaceEntry(
            availability="live", availability_label=live, provided_by="T060", **values
        )  # type: ignore[arg-type]

    return ReadSurfaceIndexResponse(
        auth="모든 경로에 X-API-Key 헤더가 필요하다. 쓰기 경로는 없다.",
        entries=[
            entry(
                key="monthly_flow",
                name="월 흐름표",
                path=f"{READ_PREFIX}/monthly-flow",
                questions=["Q1"],
                definition=FLOW_DEFINITION,
                parameters=["start_period", "end_period"],
                notes="adjustability_source_totals에서 카테고리 묶음 상속 등 출처별 순지출을 읽는다.",
            ),
            ReadSurfaceEntry(
                key="daily_flow",
                name="날짜별 흐름",
                path=f"{READ_PREFIX}/daily-flow",
                questions=["Q1"],
                definition="daily_flow.v1",
                parameters=["period"],
                availability="live",
                availability_label=live,
                provided_by="T087",
                notes="월 흐름표와 같은 줄을 거래일로 묶는다. 날짜별 합은 그 달 월 흐름표와 같다.",
            ),
            entry(
                key="spend_cube",
                name="지출 큐브 질의",
                path=f"{READ_PREFIX}/spend-cube",
                questions=["Q1", "Q3"],
                definition=SPEND_CUBE_DEFINITION,
                parameters=[
                    "start_period",
                    "end_period",
                    "group_by",
                    "effective_category_major",
                    "effective_category_minor",
                    "merchant",
                    "payment_form",
                    "commitment_kind",
                    "adjustability",
                    "adjustability_source",
                    "flow_row",
                    "one_off",
                    "spend_scope",
                    "limit",
                ],
                notes=(
                    "할부 회차를 뺀 지출은 group_by=commitment_kind로 할부 줄을 따로 보거나 "
                    "월 흐름표의 total_outflow − committed_installment_total로 읽는다. "
                    "조정 가능성 출처는 group_by=adjustability_source 또는 "
                    "adjustability_source=category_commitment로 읽는다. "
                    "기본은 일회성 포함·총지급이며 living은 대출 줄을 제외한다."
                ),
            ),
            entry(
                key="comparison_monthly_flow",
                name="월 흐름표 비교",
                path=f"{READ_PREFIX}/comparison/monthly-flow",
                questions=["Q1", "Q2"],
                definition="comparison.v1",
                parameters=["period", "baseline"],
            ),
            entry(
                key="comparison_contributions",
                name="변화 기여",
                path=f"{READ_PREFIX}/comparison/contributions",
                questions=["Q2", "Q3"],
                definition="comparison.v1",
                parameters=[
                    "period",
                    "adjustability",
                    "partial_month",
                    "level",
                    "category",
                    "limit",
                    "baseline",
                    "lists",
                    "one_off",
                    "spend_scope",
                ],
            ),
            ReadSurfaceEntry(
                key="one_off_events",
                name="일회성 지출",
                path=f"{READ_PREFIX}/one-off-events",
                questions=["Q1", "Q3"],
                definition="one_off_events.v1",
                availability="live",
                availability_label=live,
                provided_by="T067",
                notes="직접 소속과 환불 게시월 기준 귀속 금액을 제공한다.",
            ),
            ReadSurfaceEntry(
                key="spending_reference",
                name="연간성 지출 참고와 한도 대비",
                path=f"{READ_PREFIX}/spending-reference",
                questions=["Q1", "Q3"],
                definition="spending_reference.v1",
                parameters=["period"],
                availability="live",
                availability_label=live,
                provided_by="T062",
                notes="12개월 월 환산은 참고값. 한도 대비는 완전한 마감월에만. 한도 이력은 인증된 /spending-limits API로 사람이 입력한다.",
            ),
            entry(
                key="review_items",
                name="사후 검토할 거래",
                path=f"{READ_PREFIX}/review-items",
                questions=["Q2", "Q3"],
                definition="review_items.v1",
                parameters=["period", "limit"],
            ),
            entry(
                key="commitments",
                name="약정 목록",
                path=f"{READ_PREFIX}/commitments",
                questions=["Q4"],
                definition="commitments.v1",
                parameters=["period", "status", "view", "include_history"],
                notes=(
                    "category_commitment_member_counts는 카테고리 묶음 상속이 실제 적용된 "
                    "거래 수다. adjustability는 묶음에 기록된 값이다. section과 section_totals로 "
                    "대출·끝이 있는 약정·계속되는 약정을 구분한다. include_history=true면 "
                    "달별 관측액과 기간 칸을 함께 준다(T086)."
                ),
            ),
            ReadSurfaceEntry(
                key="net_worth_months",
                name="마감월 순자산 변화",
                path="/api/v1/metrics/net-worth/months",
                questions=["Q5"],
                definition=RECONCILIATION_DEFINITION,
                availability="live",
                availability_label=live,
                provided_by="T092",
                response_field="months",
                notes="월별 마지막 자산 스냅샷 사이의 변화. 빈 달은 다음 구간에 포함하고 두 날짜로 대조를 조회한다.",
            ),
            ReadSurfaceEntry(
                key="net_worth_intervals",
                name="스냅샷 구간 목록",
                path="/api/v1/metrics/net-worth/intervals",
                questions=["Q5"],
                definition=RECONCILIATION_DEFINITION,
                availability="live",
                availability_label=live,
                provided_by="T061",
                parameters=["limit"],
                notes=(
                    "종류별 스냅샷 날짜와 연속된 자산 스냅샷 구간. "
                    "공통 봉투 없이 지표 응답을 그대로 준다. 상태 어휘가 따로 있다 "
                    "(응답의 status, status_reasons)."
                ),
            ),
            ReadSurfaceEntry(
                key="net_worth_reconciliation",
                name="순자산 대조",
                path="/api/v1/metrics/net-worth/reconciliation",
                questions=["Q5"],
                definition=RECONCILIATION_DEFINITION,
                availability="live",
                availability_label=live,
                provided_by="T061",
                parameters=["start_date", "end_date"],
                notes=(
                    "순자산 변동 = 잔여 + 대출 잔액 감소 + 투자 평가 변동 + 설명되지 않는 차이. "
                    "공통 봉투 없이 지표 응답을 그대로 준다. 상태 어휘가 따로 있다 "
                    "(응답의 status, status_reasons)."
                ),
            ),
            ReadSurfaceEntry(
                key="emergency_fund",
                name="비상금 개월 수",
                path="/api/v1/metrics/net-worth/emergency-fund",
                questions=["Q5"],
                definition=EMERGENCY_FUND_DEFINITION,
                availability="live",
                availability_label=live,
                provided_by="T061",
                parameters=[],
                notes=(
                    "현금성 자산을 월 보호 지급 또는 일회성을 뺀 월 총지급의 중앙값으로 나눈다. "
                    "공통 봉투 없이 지표 응답을 그대로 준다. 상태 어휘가 따로 있다 "
                    "(응답의 status, status_reasons)."
                ),
            ),
            entry(
                key="data_status",
                name="자료 현황",
                path=f"{READ_PREFIX}/data-status",
                questions=["Q6"],
                definition="data_status.v1",
            ),
            ReadSurfaceEntry(
                key="hygiene_summary",
                name="정리할 항목",
                path=f"{READ_PREFIX}/hygiene-summary",
                response_field="data.items",
                questions=["Q6"],
                definition="hygiene_summary.v1",
                availability="live",
                availability_label=live,
                provided_by="T073",
                notes="정리 화면별 건수·금액·기준일·경로. 항목 간 합계나 후보 탐색 없음.",
            ),
            ReadSurfaceEntry(
                key="month_end_projection",
                name="진행월 월말 순현금흐름 전망",
                path=f"{READ_PREFIX}/month-projection",
                response_field="data",
                questions=[],
                definition="monthly_projection (T064)",
                availability="live",
                availability_label=live,
                provided_by="T064",
                parameters=["reference_date"],
                notes=(
                    "공통 읽기 봉투의 data에 기존과 같은 전망 객체. 진행월의 관측값 + 남은 기간 가정 "
                    "= 월말 순현금흐름(projected_month_end_net). 월말을 넘는 전망은 없다. "
                    "completeness가 빠진 구성 요소(남은 금액을 0으로 둔 수입 출처, 지출 가정에 "
                    "넣지 않은 대출, 추정 못 한 지출)를 밝힌다. as_of는 전체 자료 기준일이고 data.as_of_date는 전망 기준일이다."
                ),
            ),
            ReadSurfaceEntry(
                key="month_projection_accuracy",
                name="월말 전망의 지난 오차",
                path="/api/v1/canonical-views/month-projection/accuracy",
                questions=[],
                definition=PROJECTION_ACCURACY_DEFINITION,
                availability="live",
                availability_label=live,
                provided_by="T064",
                parameters=["reference_date"],
                notes=(
                    "최근 마감월에 같은 전망 코드를 다시 돌려 흐름표 잔여와 비교한 오차"
                    "(기준일 구간별 중앙값). 읽기 전용, 저장하지 않는다."
                ),
            ),
        ],
        questions=dict(QUESTION_LABELS),
        status_vocabulary=dict(STATUS_LABELS),
        format_rules=FORMAT_RULES,
        migration_document="docs/agents/read-surface-migration.md",
        signed_ratio_fields=dict(SIGNED_RATIO_FIELDS),
        vocabulary_mapping=list(VOCABULARY_MAPPING),
    )
