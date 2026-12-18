from datetime import date, datetime, time
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, computed_field, Field, model_validator

from app.schemas.asset import LoanRepaymentEstimateMetadata


RepaymentType = Literal["principal", "interest", "mixed", "unknown"]
LoanCandidateReviewStatus = Literal["pending", "not_candidate"]
LoanCandidateReviewFilter = Literal["all", "pending", "not_candidate"]
LoanKind = Literal[
    "unknown",
    "overdraft",
    "equal_principal_interest",
    "equal_principal",
    "bullet",
    "other",
]
LoanLinkStateFilter = Literal["all", "linked", "unlinked"]


class LoanAccountCandidateResponse(BaseModel):
    loan_account_id: int | None
    lender: str
    product_name: str
    display_name_user: str | None = None
    display_name: str
    loan_kind: LoanKind = "unknown"
    loan_start_date: date | None
    loan_maturity_date: date | None
    as_of_date: date | None = None
    latest_snapshot_date: date | None
    is_active: bool = False
    is_hidden: bool = False
    is_matured: bool = False
    is_stale: bool = False
    lifecycle_status: str = "no_snapshot"
    latest_balance: Decimal | None
    last_observed_balance: Decimal | None = None
    last_observed_principal: Decimal | None = None
    last_observed_snapshot_date: date | None = None
    included_in_active_summary: bool = False
    excluded_from_summary_reason: str | None = None
    stable_identity_status: str = "stable_lender_product"
    stable_identity_reason: str | None = None
    latest_interest_rate: Decimal | None

    # T085: /loans/summary and /read/commitments name the same snapshot dates
    # start_date / maturity_date (end_date). Readers that look for those names
    # here found nothing, so the same values are also served under them.
    @computed_field(
        description="loan_start_date와 같은 값(/loans/summary의 start_date와 같은 이름)."
    )
    @property
    def start_date(self) -> date | None:
        return self.loan_start_date

    @computed_field(
        description=(
            "loan_maturity_date와 같은 값(/loans/summary의 maturity_date, "
            "/read/commitments의 end_date와 같은 만기일)."
        )
    )
    @property
    def maturity_date(self) -> date | None:
        return self.loan_maturity_date


class LoanAccountsResponse(BaseModel):
    items: list[LoanAccountCandidateResponse]


class LoanAccountMetadataUpdateRequest(BaseModel):
    loan_account_id: int | None = None
    lender: str | None = None
    product_name: str | None = None
    display_name_user: str | None = Field(default=None, max_length=200)
    loan_kind: LoanKind | None = None
    is_hidden: bool | None = None

    @model_validator(mode="after")
    def validate_account_target(self) -> "LoanAccountMetadataUpdateRequest":
        has_account_id = self.loan_account_id is not None
        has_lender_product = bool(self.lender and self.product_name)
        if not has_account_id and not has_lender_product:
            raise ValueError("loan_account_id or lender/product_name is required")
        if has_account_id and (self.lender or self.product_name):
            raise ValueError("use either loan_account_id or lender/product_name")
        return self


class LoanTransactionLinkUpsertRequest(BaseModel):
    loan_account_id: int | None = None
    lender: str | None = None
    product_name: str | None = None
    repayment_type: RepaymentType = "unknown"
    memo: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def validate_account_target(self) -> "LoanTransactionLinkUpsertRequest":
        has_account_id = self.loan_account_id is not None
        has_lender_product = bool(self.lender and self.product_name)
        if not has_account_id and not has_lender_product:
            raise ValueError("loan_account_id or lender/product_name is required")
        if has_account_id and (self.lender or self.product_name):
            raise ValueError("use either loan_account_id or lender/product_name")
        return self


class LoanTransactionLinkBulkUpsertRequest(LoanTransactionLinkUpsertRequest):
    transaction_ids: list[int] = Field(min_length=1)


class LoanTransactionLinkBulkUpsertResponse(BaseModel):
    updated: int


class LoanCandidateReviewPatchRequest(BaseModel):
    review_status: LoanCandidateReviewStatus
    memo: str | None = Field(default=None, max_length=1000)


class LoanCandidateReviewResponse(BaseModel):
    candidate_key: str
    candidate_type: Literal["loan_transaction"]
    transaction_id: int
    review_status: LoanCandidateReviewStatus
    memo: str | None = None
    reviewed_at: datetime | None = None


class LoanTransactionLinkItem(BaseModel):
    transaction_id: int
    loan_account_id: int
    lender: str
    product_name: str
    display_name_user: str | None = None
    display_name: str
    loan_kind: LoanKind = "unknown"
    repayment_type: RepaymentType
    source: Literal["manual", "auto"]
    memo: str | None
    created_at: datetime
    updated_at: datetime


class TransactionLoanLinkResponse(BaseModel):
    link: LoanTransactionLinkItem | None


class LoanTransactionMappingItem(BaseModel):
    transaction_id: int
    date: date
    time: time
    type: str
    effective_category_major: str
    effective_category_minor: str | None
    description: str
    merchant: str
    amount: int
    currency: str
    payment_method: str | None
    memo: str | None
    link: LoanTransactionLinkItem | None
    suggested_loan_account_id: int | None = None
    suggestion_basis: Literal["rule", "history"] | None = None
    suggestion_confidence: Literal["high", "medium", "low"] | None = None
    suggestion_reasons: list[str] = Field(default_factory=list)
    suggestion_ambiguous: bool = False


class LoanTransactionMappingListResponse(BaseModel):
    total: int
    page: int
    per_page: int
    items: list[LoanTransactionMappingItem]


class LoanEstimateRecalculateRequest(BaseModel):
    loan_account_ids: list[int] = Field(min_length=1, max_length=100)
    reset_invalid_manual_null: bool = False


class LoanEstimateRecalculationItem(LoanRepaymentEstimateMetadata):
    loan_account_id: int
    loan_id: int
    snapshot_date: date
    monthly_payment: Decimal | None
    monthly_payment_source: str | None


class LoanEstimateRecalculateResponse(BaseModel):
    items: list[LoanEstimateRecalculationItem]


class LoanSuggestionAcceptItem(BaseModel):
    transaction_id: int
    loan_account_id: int


class LoanSuggestionAcceptRequest(BaseModel):
    items: list[LoanSuggestionAcceptItem] = Field(min_length=1, max_length=200)
