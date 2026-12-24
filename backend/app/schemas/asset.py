from enum import StrEnum
from datetime import date
from decimal import Decimal

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, model_validator


class NetWorthAggregationBasis(BaseModel):
    negative_asset_excluded_total: Decimal = Decimal("0")
    aggregation_basis: str = "nonnegative_asset_rows_minus_liability_rows"


class AssetSnapshotTotalsResponse(NetWorthAggregationBasis):
    snapshot_date: date
    asset_total: Decimal
    liability_total: Decimal
    net_worth: Decimal


class NetWorthBreakdownItemResponse(BaseModel):
    side: str
    category: str
    amount: Decimal
    ratio: float | None


class NetWorthLiabilityItemResponse(BaseModel):
    id: int
    category: str
    product_name: str
    amount: Decimal


class NetWorthBreakdownResponse(NetWorthAggregationBasis):
    snapshot_date: date | None
    asset_total: Decimal
    negative_asset_excluded_total: Decimal = Decimal("0")
    liability_total: Decimal
    net_worth: Decimal
    items: list[NetWorthBreakdownItemResponse]
    liability_items: list[NetWorthLiabilityItemResponse] = Field(
        default_factory=list,
        description="Liability rows of the same snapshot. They sum to liability_total.",
    )


class AssetLiabilityHealthResponse(NetWorthAggregationBasis):
    snapshot_date: date | None
    cash_equivalent_total: Decimal
    asset_total: Decimal
    negative_asset_excluded_total: Decimal = Decimal("0")
    liability_total: Decimal
    net_worth: Decimal
    monthly_required_spend: Decimal
    monthly_required_spend_source: str = "manual_query_param"
    emergency_fund_months: float | None
    emergency_fund_target_months: int
    target_progress_ratio: float | None
    monthly_debt_payment: Decimal
    monthly_income: Decimal
    monthly_income_source: str = "manual_query_param"
    derived_from_periods: list[str] = Field(default_factory=list)
    input_as_of_date: date | None = None
    required_spend_period: str | None = None
    required_spend_essential_total: Decimal = Decimal("0")
    required_spend_additional_debt_total: Decimal = Decimal("0")
    debt_payment_snapshot_date: date | None = None
    manual_input_overrides: list[str] = Field(default_factory=list)
    debt_payment_ratio: float | None
    debt_to_asset_ratio: float | None
    confidence: str
    assumptions: list[str]


class AssetLiquidityPatchRequest(BaseModel):
    liquidity_tier: Literal["immediate", "near_liquid", "illiquid"] | None = None
    is_cash_equivalent: bool | None = None


CashEquivalentBasis = Literal[
    "manual",
    "liquidity_tier",
    "asset_category",
    "product_name",
    "locked_name",
    "excluded_amount",
    "immediate_with_manual_exclusion",
    "unknown",
]


class AssetSnapshotItemResponse(BaseModel):
    id: int
    snapshot_date: date
    side: str
    category: str
    product_name: str
    amount: Decimal
    liquidity_tier: str | None
    is_cash_equivalent: bool | None
    cash_equivalent_effective: bool | None = Field(
        description="Emergency-fund inclusion. Null means no signal, not counted as cash."
    )
    cash_equivalent_basis: CashEquivalentBasis


class TossAssetGroup(BaseModel):
    snapshot_date: date
    asset_ids: list[int]
    amount: Decimal
    revision: str


class TossLiquidityChanges(AssetLiquidityPatchRequest):
    model_config = ConfigDict(extra="forbid", strict=True)


class TossLiquidityPatchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    snapshot_date: date
    asset_ids: list[StrictInt] = Field(min_length=1)
    revision: str = Field(pattern="^[a-f0-9]{64}$")
    changes: TossLiquidityChanges

    @model_validator(mode="after")
    def validate_members_and_changes(self):
        if len(set(self.asset_ids)) != len(self.asset_ids):
            raise ValueError("Duplicate asset IDs")
        if not self.changes.model_fields_set:
            raise ValueError("At least one liquidity field is required")
        return self


class TossLiquidityPatchResponse(BaseModel):
    updated_count: int


class AssetSnapshotsResponse(BaseModel):
    items: list[AssetSnapshotTotalsResponse]
    asset_items: list[AssetSnapshotItemResponse] = Field(default_factory=list)
    toss_group: TossAssetGroup | None = None


class SnapshotComparisonMode(StrEnum):
    LATEST_AVAILABLE_VS_PREVIOUS_AVAILABLE = "latest_available_vs_previous_available"
    LAST_CLOSED_MONTH_VS_PREVIOUS_CLOSED_MONTH = (
        "last_closed_month_vs_previous_closed_month"
    )
    SELECTED_SNAPSHOT_VS_BASELINE_SNAPSHOT = "selected_snapshot_vs_baseline_snapshot"


class AssetSnapshotComparisonDeltaResponse(BaseModel):
    asset_total: Decimal
    liability_total: Decimal
    net_worth: Decimal
    asset_total_pct: float | None
    liability_total_pct: float | None
    net_worth_pct: float | None


class AssetSnapshotComparisonResponse(BaseModel):
    comparison_mode: SnapshotComparisonMode
    current: AssetSnapshotTotalsResponse | None
    baseline: AssetSnapshotTotalsResponse | None
    delta: AssetSnapshotComparisonDeltaResponse | None
    comparison_days: int | None
    is_partial: bool
    is_stale: bool
    can_compare: bool
    comparison_label: str


class NetWorthPointResponse(NetWorthAggregationBasis):
    snapshot_date: date
    net_worth: Decimal


class NetWorthHistoryResponse(BaseModel):
    items: list[NetWorthPointResponse]


class InvestmentItemResponse(BaseModel):
    product_type: str | None
    broker: str
    product_name: str
    cost_basis: Decimal | None
    market_value: Decimal | None
    return_rate: Decimal | None
    pct_of_investment_total: float | None = None


class InvestmentTotalsResponse(BaseModel):
    cost_basis: Decimal
    market_value: Decimal


class InvestmentSummaryResponse(BaseModel):
    snapshot_date: date | None
    items: list[InvestmentItemResponse]
    totals: InvestmentTotalsResponse


class InsuranceContractItemResponse(BaseModel):
    id: int
    snapshot_date: date
    insurer: str
    product_name: str
    contract_status: str | None
    total_paid: Decimal | None
    contract_date: date | None
    maturity_date: date | None


class InsurancePremiumEstimateResponse(BaseModel):
    period: str | None
    amount: Decimal | None
    assumptions: list[str]
    basis: dict[str, object] | None = None


class InsuranceSummaryResponse(BaseModel):
    snapshot_date: date | None
    has_contract_snapshot: bool = False
    missing_reason: str | None = None
    expected_source: str = "BankSalad 4.보험현황"
    items: list[InsuranceContractItemResponse]
    monthly_premium_estimate: InsurancePremiumEstimateResponse


class LoanRepaymentEstimateMetadata(BaseModel):
    monthly_payment_missing_reason: str | None = None
    monthly_payment_estimate_basis: str | None = None
    monthly_payment_observation_months: list[str] = Field(default_factory=list)
    monthly_payment_first_installment_period: str | None = Field(
        default=None,
        description=(
            "대출 시작 직후 첫 회차가 관측 창에 있어 추정에서 뺀 달(YYYY-MM). 첫 회차는 "
            "시작일부터 첫 상환일까지 짧은 기간 이자만 붙어 평소 월상환액과 다르다."
        ),
    )
    monthly_payment_estimate_window_start: date | None = None
    monthly_payment_estimate_window_end: date | None = None
    monthly_payment_min_observations: int | None = None


class LoanItemResponse(LoanRepaymentEstimateMetadata):
    id: int | None = None
    loan_type: str | None
    lender: str
    product_name: str
    principal: Decimal | None
    balance: Decimal | None
    interest_rate: Decimal | None
    monthly_payment: Decimal | None = None
    repayment_method: str | None = None
    monthly_payment_source: str | None = None
    repayment_method_source: str | None = None
    loan_kind: str | None = None
    start_date: date | None
    maturity_date: date | None


class LoanRepaymentMetadataPatchRequest(BaseModel):
    monthly_payment_mode: Literal["automatic"] | None = None
    repayment_method_mode: Literal["automatic"] | None = None
    monthly_payment: Decimal | None = Field(default=None, ge=0)
    repayment_method: (
        Literal[
            "principal_interest",
            "principal_equal",
            "interest_only",
            "unknown",
        ]
        | None
    ) = None

    @model_validator(mode="after")
    def validate_automatic_reset(self) -> "LoanRepaymentMetadataPatchRequest":
        for field in ("monthly_payment", "repayment_method"):
            mode_field = f"{field}_mode"
            if mode_field not in self.model_fields_set:
                continue
            if getattr(self, mode_field) is None:
                raise ValueError(f"{mode_field} must be automatic when supplied")
            if field in self.model_fields_set:
                raise ValueError(f"{field} and {mode_field} are mutually exclusive")
        return self


class LoanRepaymentMetadataResponse(LoanRepaymentEstimateMetadata):
    id: int
    snapshot_date: date
    lender: str
    product_name: str
    monthly_payment: Decimal | None
    repayment_method: str | None
    monthly_payment_source: str | None = None
    repayment_method_source: str | None = None


class LoanTotalsResponse(BaseModel):
    principal: Decimal
    balance: Decimal


class LoanSummaryResponse(BaseModel):
    snapshot_date: date | None
    as_of_date: date | None = None
    summary_scope: str = "active_loans_only"
    excluded_historical_count: int = 0
    items: list[LoanItemResponse]
    totals: LoanTotalsResponse
