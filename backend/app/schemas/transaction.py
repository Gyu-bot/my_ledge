from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field

from app.schemas.common import PaginatedResponse
from app.schemas.metrics import OneOffMode
from app.schemas.nature_axes import CommitmentKind


AxisSource = Literal[
    "transaction",
    "commitment",
    "category_commitment",
    "category_default",
    "loan_link",
    "installment_link",
    "none",
    "not_applicable",
    "not_effective",
]
FlowRowSource = Literal["own_line", "refund_allocated_to_purchase", "no_flow_line"]


class TransactionAxes(BaseModel):
    """Resolved two-axis nature and monthly-flow row (T056), from the views.

    Read from vw_transaction_nature and vw_metric_flow_lines; never re-derived.
    Sources: transaction (set on the transaction, including putting it in a
    bundle), commitment (a recurring bundle's rule or attribute),
    category_commitment (inherited adjustability), category_default,
    loan_link / installment_link, none (nothing set:
    ad_hoc or undecided), not_applicable (수입·이체 등), not_effective
    (deleted / merged / superseded rows are outside the metric views).
    """

    payment_form: str | None = Field(
        default=None, description="committed / ad_hoc / not_applicable."
    )
    payment_form_source: AxisSource | None = None
    commitment_kind: str | None = Field(
        default=None, description="loan / installment / recurring (약정일 때)."
    )
    adjustability: str | None = Field(
        default=None,
        description="protected / adjustable / undecided / not_applicable.",
    )
    adjustability_source: AxisSource | None = None
    flow_row: str | None = Field(
        default=None,
        description=(
            "월 흐름표 줄. 자기 줄이 있으면 그 줄, 전부 구매에 배분된 환불이면 구매의 줄."
        ),
    )
    flow_rows: list[str] = Field(
        default_factory=list,
        description="이 거래의 모든 흐름 줄(환불 일부가 다른 구매에 배분되면 둘 이상).",
    )
    flow_row_source: FlowRowSource | None = Field(
        default=None,
        description=(
            "own_line: 거래 자신의 분류. refund_allocated_to_purchase: 확정 정산으로 "
            "구매에 배분된 환불이라 구매의 분류. no_flow_line: 유효 KRW 거래가 아님."
        ),
    )


class TransactionRecord(BaseModel):
    id: int
    date: date
    time: time
    type: str
    category_major: str
    category_minor: str | None
    category_major_user: str | None
    category_minor_user: str | None
    effective_category_major: str
    effective_category_minor: str | None
    description: str
    merchant: str
    amount: int
    currency: str
    payment_method: str | None
    memo: str | None
    is_deleted: bool
    merged_into_id: int | None
    is_edited: bool
    source: str
    created_at: datetime
    updated_at: datetime


class TransactionResponse(TransactionAxes, TransactionRecord):
    """Stored transaction fields, resolved axes and direct one-off membership."""

    one_off_event_id: int | None = None
    one_off_event_name: str | None = None


class TransactionListTotals(BaseModel):
    """KRW amounts of the matching lines over every page (T086)."""

    expense_net: int = Field(description="지출에서 환불을 뺀 값(원).")
    income: int
    transfer_in: int
    transfer_out: int
    transaction_count: int = Field(description="합계에 넣은 거래 수.")
    excluded_transaction_count: int = Field(
        description="목록에는 있지만 합계에서 뺀 거래 수(원화 외, 삭제·병합된 거래)."
    )


class TransactionDayTotal(BaseModel):
    date: date
    expense_net: int
    income: int
    transaction_count: int


class TransactionCategoryCount(BaseModel):
    category_major: str = Field(description="유효 대분류. 비어 있으면 빈 문자열.")
    transaction_count: int


class TransactionTypeCategoryCount(TransactionCategoryCount):
    type: str


class TransactionTypeCount(BaseModel):
    type: str
    transaction_count: int


class TransactionListSummary(BaseModel):
    """``include_summary=true``일 때만 채우는 조건 전체의 요약."""

    amount_basis: Literal["transactions", "matching_flow_lines"] = Field(
        description=(
            "transactions: 조건에 맞는 거래의 금액. matching_flow_lines: 흐름 줄 조건을 쓴 "
            "경우 그 조건에 맞는 줄의 금액(환불이 배분된 거래는 맞는 부분만)."
        )
    )
    excluded: list[str] = Field(
        default_factory=lambda: ["is_deleted", "merged_into_id", "non_krw_currency"],
        description="금액 합계에서 빼는 거래.",
    )
    totals: TransactionListTotals
    day_totals: list[TransactionDayTotal] = Field(
        description=(
            "이 페이지에 나온 날짜들의 하루 전체 합계(다른 페이지의 거래 포함), 같은 조건."
        )
    )
    type_category_counts: list[TransactionTypeCategoryCount] = Field(
        description="유형과 카테고리 조건만 뺀 유형·유효 대분류별 거래 수."
    )
    type_counts: list[TransactionTypeCount] = Field(
        description=(
            "유형과 카테고리 조건만 뺀 유형별 거래 수. 환불이 여러 대분류에 나뉜 거래도 "
            "한 번만 세므로 type_category_counts의 합보다 작을 수 있다."
        )
    )
    category_counts: list[TransactionCategoryCount] = Field(
        description="카테고리 조건만 빼고 나머지 조건은 그대로 둔 대분류별 거래 수."
    )


class TransactionListResponse(PaginatedResponse):
    items: list[TransactionResponse]
    summary: TransactionListSummary | None = Field(
        default=None, description="include_summary=true일 때만 채운다."
    )


class TransactionFilterOptionsResponse(BaseModel):
    category_options: list[str]
    category_minor_options: list[str]
    category_minor_options_by_major: dict[str, list[str]]
    payment_method_options: list[str]


class TransactionSummaryItem(BaseModel):
    period: str
    amount: int


class TransactionSummaryBasis(BaseModel):
    aggregation_surface: str
    amount_sign_convention: str
    included_types: list[str]
    excluded_types: list[str]
    includes_loan_repayments: bool
    excludes_deleted: bool
    excludes_merged: bool
    canonical_cashflow_equivalent: bool


class TransactionSummaryResponse(BaseModel):
    basis: TransactionSummaryBasis
    items: list[TransactionSummaryItem]


class CategorySummaryItem(BaseModel):
    category: str
    amount: int


class CategorySummaryResponse(BaseModel):
    items: list[CategorySummaryItem]


class CategoryTimelineItem(BaseModel):
    period: str
    category: str
    amount: int


class CategoryTimelineResponse(BaseModel):
    items: list[CategoryTimelineItem]


class PaymentMethodSummaryItem(BaseModel):
    payment_method: str | None
    amount: int


class PaymentMethodSummaryResponse(BaseModel):
    items: list[PaymentMethodSummaryItem]


class TransactionCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    time: time
    type: str
    category_major: str
    category_minor: str | None = None
    description: str
    merchant: str | None = None
    amount: int
    payment_method: str | None = None
    memo: str | None = None


class TransactionUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category_major_user: str | None = None
    category_minor_user: str | None = None
    merchant: str | None = None
    memo: str | None = None


class TransactionBulkUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ids: list[int] = Field(min_length=1)
    merchant: str | None = None
    category_major_user: str | None = None
    category_minor_user: str | None = None
    memo: str | None = None


class TransactionBulkUpdateResponse(BaseModel):
    updated: int


class TransactionBulkMutationRequest(BaseModel):
    ids: list[int] = Field(min_length=1)


class TransactionBulkMutationPreview(BaseModel):
    count: int
    period_start: date | None
    period_end: date | None
    expense_total: int
    representative_merchants: list[str]

    @computed_field
    @property
    def selected_raw_expense_net(self) -> int:
        """Selected raw expense rows, source currencies, net of positive refunds."""
        return self.expense_total

    @computed_field
    @property
    def field_scopes(self) -> dict[str, str]:
        return {
            "expense_total": "selected_raw_expense_net: 선택한 원본 지출의 -amount 합. "
            "환불 차감, 대출 포함. 선택 작업의 삭제·복원 대상도 포함하며 "
            "통화별 환산·제외 없음. 월 흐름표 총지급이 아님."
        }


class TransactionBulkMutationResponse(BaseModel):
    updated: int
    preview: TransactionBulkMutationPreview


class MergeTargetRequest(BaseModel):
    date: date
    time: time
    type: str
    category_major: str
    category_minor: str | None = None
    description: str
    amount: int
    payment_method: str | None = None


class TransactionMergeRequest(BaseModel):
    source_ids: list[int] = Field(min_length=1)
    target: MergeTargetRequest


TransactionGroupBy = Literal["month", "week", "day"]
TransactionTypeFilter = Literal["지출", "수입", "이체", "income_expense", "all"]
TransactionSourceFilter = Literal["import", "manual", "all"]
TransactionCategoryLevel = Literal["major", "minor"]
TransactionEditedFilter = Literal["true", "false", "all"]
TransactionSort = Literal["date_desc", "date_asc", "abs_amount_desc", "abs_amount_asc"]
# Monthly-flow line filters (T059): values exactly as vw_metric_flow_lines
# stores them. A transaction matches when one of its flow lines matches every
# given value; nothing is re-derived in Python.
TransactionFlowRowFilter = Literal[
    "income_undetermined",
    "committed_loan",
    "committed_installment",
    "committed_recurring",
    "ad_hoc_protected",
    "ad_hoc_adjustable",
    "undecided",
    "transfer_undetermined",
    "other_type",
]
TransactionPaymentFormFilter = Literal["committed", "ad_hoc", "not_applicable"]
TransactionAdjustabilityFilter = Literal[
    "protected", "adjustable", "undecided", "not_applicable"
]
TransactionCommitmentKindFilter = CommitmentKind | Literal[""]
TransactionOneOffFilter = OneOffMode | bool
