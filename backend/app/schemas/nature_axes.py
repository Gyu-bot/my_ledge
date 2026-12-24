"""Request/response contracts for the two-axis nature API (T056)."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.bulk_transaction_edit import BulkTransactionEditRequest

AdjustabilityValue = Literal["protected", "adjustable"]
ResolvedAdjustability = Literal[
    "protected", "adjustable", "undecided", "not_applicable"
]
ExpenseAdjustabilitySource = Literal[
    "fixed_loan",
    "fixed_installment",
    "transaction",
    "commitment",
    "category_commitment",
    "category_default",
    "none",
]
AdjustabilitySource = ExpenseAdjustabilitySource | Literal["not_applicable"]
PaymentForm = Literal["committed", "ad_hoc", "not_applicable"]
CommitmentKind = Literal["loan", "installment", "recurring"]
MerchantMatch = Literal["exact", "prefix", "contains"]
CommitmentScope = Literal["merchant", "category"]
CommitmentCycle = Literal["monthly", "yearly", "n_times"]
CommitmentAmountKind = Literal["fixed", "variable"]
NatureOrigin = Literal["migration", "user", "legacy_edit"]
MembershipMode = Literal["rule", "explicit", "excluded"]
MembershipAction = Literal["add", "remove", "restore"]
MembershipRejectionReason = Literal[
    "not_found",
    "inactive",
    "not_expense",
    "not_krw",
    "loan_linked",
    "installment_linked",
    "one_off_member",
    "not_member",
    "not_excluded_for_rule",
]


class CategoryAdjustabilityDefaultRequest(BaseModel):
    category_major: str = Field(min_length=1, max_length=50)
    category_minor: str | None = Field(
        default=None,
        max_length=50,
        description="Null sets the default for the whole major category.",
    )
    adjustability: AdjustabilityValue


class CategoryAdjustabilityDefaultResponse(BaseModel):
    id: int
    category_major: str
    category_minor: str | None
    adjustability: AdjustabilityValue
    created_at: datetime
    updated_at: datetime


class CategoryAdjustabilityDefaultListResponse(BaseModel):
    items: list[CategoryAdjustabilityDefaultResponse]


class _CommitmentAttributes(BaseModel):
    label: str | None = Field(default=None, max_length=200)
    cycle: CommitmentCycle | None = Field(
        default=None,
        description="Null keeps the cycle empty; confirmation is recorded separately.",
    )
    total_count: int | None = Field(
        default=None, ge=1, description="Number of payments; only for cycle=n_times."
    )
    amount_kind: CommitmentAmountKind | None = Field(
        default=None, description="fixed or variable amount; null = 미정."
    )
    adjustability: AdjustabilityValue | None = Field(
        default=None, description="Commitment-level adjustability; null = 미정."
    )
    start_date: date | None = None
    end_date: date | None = None
    memo: str | None = Field(default=None, max_length=2000)


def _check_cycle_and_dates(
    cycle: str | None,
    total_count: int | None,
    start_date: date | None,
    end_date: date | None,
) -> None:
    if cycle == "n_times" and total_count is None:
        raise ValueError("total_count is required for cycle=n_times")
    if cycle != "n_times" and total_count is not None:
        raise ValueError("total_count is only allowed for cycle=n_times")
    if start_date is not None and end_date is not None and end_date < start_date:
        raise ValueError("end_date must not be before start_date")


def _check_merchant_match(scope: str, mode: str, merchant: str | None) -> None:
    if mode not in ("exact", "prefix", "contains"):
        raise ValueError("merchant_match must be exact, prefix or contains")
    if mode in ("prefix", "contains") and (
        scope != "merchant" or len("".join((merchant or "").split())) < 2
    ):
        raise ValueError(
            f"{mode} requires a merchant scope and at least 2 non-space characters"
        )


class RecurringCommitmentCreateRequest(_CommitmentAttributes):
    match_scope: CommitmentScope
    merchant_match: MerchantMatch = "exact"
    merchant: str | None = Field(default=None, max_length=500)
    category_major: str = Field(min_length=1, max_length=50)
    category_minor: str | None = Field(default=None, max_length=50)

    @model_validator(mode="after")
    def validate_shape(self) -> "RecurringCommitmentCreateRequest":
        if self.match_scope == "merchant" and not (self.merchant or "").strip():
            raise ValueError("merchant is required for match_scope=merchant")
        if self.match_scope == "category" and self.merchant is not None:
            raise ValueError("merchant must be null for match_scope=category")
        _check_merchant_match(self.match_scope, self.merchant_match, self.merchant)
        _check_cycle_and_dates(
            self.cycle, self.total_count, self.start_date, self.end_date
        )
        return self


class RecurringCommitmentUpdateRequest(BaseModel):
    """Partial update. Only fields present in the body change; null clears."""

    model_config = ConfigDict(extra="forbid")

    confirm_attributes: bool = False
    label: str | None = Field(default=None, max_length=200)
    match_scope: CommitmentScope | None = None
    merchant_match: MerchantMatch | None = None
    merchant: str | None = Field(default=None, max_length=500)
    category_major: str | None = Field(default=None, min_length=1, max_length=50)
    category_minor: str | None = Field(default=None, max_length=50)
    cycle: CommitmentCycle | None = None
    total_count: int | None = Field(default=None, ge=1)
    amount_kind: CommitmentAmountKind | None = None
    adjustability: AdjustabilityValue | None = None
    start_date: date | None = None
    end_date: date | None = None
    memo: str | None = Field(default=None, max_length=2000)


class RecurringCommitmentEndRequest(BaseModel):
    end_date: date


class RecurringCommitmentResponse(BaseModel):
    id: int
    label: str | None
    match_scope: CommitmentScope
    merchant_match: MerchantMatch = "exact"
    merchant: str | None
    category_major: str
    category_minor: str | None
    cycle: CommitmentCycle | None
    total_count: int | None
    amount_kind: CommitmentAmountKind | None
    adjustability: AdjustabilityValue | None
    start_date: date | None
    end_date: date | None
    origin: NatureOrigin
    memo: str | None
    attributes_confirmed_at: datetime | None
    needs_attribute_confirmation: bool
    observed_transaction_count: int = 0
    first_observed_date: date | None = None
    last_observed_date: date | None = None
    low_observation: bool = False
    member_transaction_count: int = Field(
        description="Effective transactions currently resolved to this commitment."
    )
    first_member_date: date | None
    last_member_date: date | None
    created_at: datetime
    updated_at: datetime


class RecurringMergeSuggestion(BaseModel):
    ids: list[int]
    suggested_prefix: str
    target_id: int


class RecurringCommitmentMergeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    target_id: int = Field(gt=0)
    source_ids: list[int] = Field(min_length=1, max_length=1000)
    merchant_match: MerchantMatch | None = None
    merchant: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_ids(self) -> "RecurringCommitmentMergeRequest":
        if (
            self.target_id in self.source_ids
            or len(set(self.source_ids)) != len(self.source_ids)
            or min(self.source_ids) < 1
        ):
            raise ValueError(
                "source_ids must be unique positive IDs excluding target_id"
            )
        return self


class RecurringCommitmentBulkDeleteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[int] = Field(min_length=1, max_length=1000)

    @model_validator(mode="after")
    def validate_ids(self) -> "RecurringCommitmentBulkDeleteRequest":
        if len(set(self.ids)) != len(self.ids) or min(self.ids) < 1:
            raise ValueError("ids must be unique positive IDs")
        return self


class RecurringCommitmentListResponse(BaseModel):
    items: list[RecurringCommitmentResponse]
    pending_confirmation_count: int
    merge_suggestions: list[RecurringMergeSuggestion] = Field(default_factory=list)


class TransactionAdjustabilityRequest(BaseModel):
    adjustability: AdjustabilityValue


class BulkTransactionAdjustabilityRequest(BulkTransactionEditRequest):
    adjustability: AdjustabilityValue | None = Field(
        description="Null clears only the transaction-level adjustability."
    )


class RecurringMembershipBulkRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    transaction_ids: list[int] = Field(min_length=1, max_length=1000)

    @model_validator(mode="after")
    def validate_ids(self) -> "RecurringMembershipBulkRequest":
        if (
            len(set(self.transaction_ids)) != len(self.transaction_ids)
            or min(self.transaction_ids) < 1
        ):
            raise ValueError("transaction_ids must be unique positive IDs")
        return self


class TransactionMembershipRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: MembershipMode
    commitment_id: int | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def validate_commitment(self) -> "TransactionMembershipRequest":
        if (self.mode == "explicit") != (self.commitment_id is not None):
            raise ValueError("commitment_id is required for explicit mode only")
        return self


class MembershipRejection(BaseModel):
    transaction_id: int
    reason: MembershipRejectionReason


class RecurringMembershipTransaction(BaseModel):
    transaction_id: int
    date: date
    merchant: str
    description: str
    effective_category_major: str
    effective_category_minor: str | None
    payment_method: str | None
    amount: int


class RecurringCommitmentMember(RecurringMembershipTransaction):
    commitment_match: Literal["rule", "explicit"]
    outside_period: bool
    membership_eligible: bool
    adjustability: ResolvedAdjustability
    adjustability_source: AdjustabilitySource


class RecurringCommitmentOverlap(RecurringMembershipTransaction):
    rule_winner_id: int
    rule_winner_label: str
    resolved_commitment_id: int | None


class RecurringCommitmentMembersResponse(BaseModel):
    commitment_id: int
    member_transaction_count: int
    members: list[RecurringCommitmentMember]
    excluded_count: int
    excluded: list[RecurringMembershipTransaction]
    overlap_count: int
    overlaps: list[RecurringCommitmentOverlap]


RecurringCandidateReviewStatus = Literal["pending", "dismissed"]


class RecurringRenamedCandidateQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")

    commitment_id: int | None = Field(default=None, gt=0)
    include_dismissed: bool = False


class RecurringRenamedCandidateTransaction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    transaction_id: int
    date: date
    merchant: str
    amount: int


RecurringMatchBasis = Literal["similar_name", "continued_monthly"]


class RecurringRenamedCandidateEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid")

    match_basis: RecurringMatchBasis
    match_basis_label: str
    reference_payment_method: str
    reference_amount_median: float
    candidate_amount_median: float
    amount_diff_pct: float
    reference_day_of_month: float
    max_day_diff: float
    last_member_date: date
    observed_count: int
    summary: str


class RecurringRenamedCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidate_key: str
    commitment_id: int
    commitment_name: str
    merchant: str
    payment_method: str
    transaction_ids: list[int]
    transactions: list[RecurringRenamedCandidateTransaction]
    review_status: RecurringCandidateReviewStatus
    evidence: RecurringRenamedCandidateEvidence


class RecurringRenamedCandidateListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[RecurringRenamedCandidate]
    dismissed_count: int


class RecurringRenamedCandidateReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    commitment_id: int = Field(gt=0)
    review_status: RecurringCandidateReviewStatus


class RecurringRenamedCandidateReviewResponse(RecurringRenamedCandidateReviewRequest):
    candidate_key: str


class NatureLevels(BaseModel):
    fixed: AdjustabilityValue | None = Field(
        description="protected while a loan or installment link exists."
    )
    transaction: AdjustabilityValue | None
    commitment: AdjustabilityValue | None
    category_commitment: AdjustabilityValue | None = Field(
        default=None,
        description="Fallback from a matching category bundle for an unset merchant bundle.",
    )
    category_default: AdjustabilityValue | None


class NatureCommitmentRef(BaseModel):
    id: int
    match: Literal["rule", "explicit"]
    label: str | None
    match_scope: CommitmentScope
    merchant_match: MerchantMatch = "exact"
    merchant: str | None
    category_major: str
    category_minor: str | None
    cycle: CommitmentCycle | None
    amount_kind: CommitmentAmountKind | None
    start_date: date | None
    end_date: date | None


class TransactionNatureResponse(BaseModel):
    transaction_id: int
    effective: bool = Field(
        description=(
            "False for deleted, merged, or superseded transactions; resolved "
            "axes are then null because metric views exclude them."
        )
    )
    type: str
    date: date
    merchant: str
    effective_category_major: str
    effective_category_minor: str | None
    payment_form: PaymentForm | None
    commitment_kind: CommitmentKind | None
    loan_account_id: int | None
    installment_plan_id: int | None
    commitment: NatureCommitmentRef | None
    inherited_category_commitment: NatureCommitmentRef | None = Field(
        default=None,
        description=(
            "Source bundle for levels.category_commitment, not a second membership. "
            "A transaction override can take precedence over this fallback."
        ),
    )
    adjustability: ResolvedAdjustability | None
    adjustability_source: AdjustabilitySource | None
    levels: NatureLevels
    excluded_from_commitments: bool
    membership_mode: MembershipMode
    membership_eligible: bool
    explicit_commitment_id: int | None
    outside_period: bool
    matching_rule_commitments: list[NatureCommitmentRef]
    installment_link_unconfirmed: bool
    necessity_conflict: bool
    override_source: NatureOrigin | None
    precedence: str = Field(
        default=(
            "지출 only: loan/installment link (fixed protected) > transaction > "
            "commitment > category_commitment > category_default > undecided. "
            "Non-expenses are not_applicable."
        )
    )
