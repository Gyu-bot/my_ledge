import type { LoanKind } from './transaction'
export type { LoanKind } from './transaction'

export interface AssetSnapshotTotals {
  id?: number
  snapshot_date: string
  side?: 'asset' | 'liability' | string
  category?: string | null
  product_name?: string | null
  amount?: string | null
  negative_asset_excluded_total?: string
  aggregation_basis?: string
  asset_total: string    // Decimal as string
  liability_total: string
  net_worth: string
  liquidity_tier?: LiquidityTier | null
  is_cash_equivalent?: boolean | null
}

export interface AssetSnapshotsResponse {
  items: AssetSnapshotTotals[]
  asset_items: AssetSnapshotItemResponse[]
  toss_group?: TossAssetGroup | null
}

export interface TossAssetGroup {
  snapshot_date: string
  asset_ids: number[]
  amount: string
  revision: string
}

export type TossGroupLiquidityPatchRequest = Omit<TossAssetGroup, 'amount'> & {
  changes: AssetLiquidityPatchRequest
}

export type LiquidityTier = 'immediate' | 'near_liquid' | 'illiquid'

export interface AssetLiquidityPatchRequest {
  liquidity_tier?: LiquidityTier | null
  is_cash_equivalent?: boolean | null
}

export interface AssetSnapshotItemResponse {
  id: number
  snapshot_date: string
  side: string
  category: string
  product_name: string
  amount: string
  liquidity_tier: LiquidityTier | null
  is_cash_equivalent: boolean | null
  cash_equivalent_effective: boolean | null
  cash_equivalent_basis: 'manual' | 'liquidity_tier' | 'asset_category' | 'product_name' | 'locked_name'
    | 'excluded_amount' | 'immediate_with_manual_exclusion' | 'unknown'
}

export type SnapshotComparisonMode =
  | 'latest_available_vs_previous_available'
  | 'last_closed_month_vs_previous_closed_month'
  | 'selected_snapshot_vs_baseline_snapshot'

export interface AssetSnapshotComparisonDelta {
  asset_total: string
  liability_total: string
  net_worth: string
  asset_total_pct: number | null
  liability_total_pct: number | null
  net_worth_pct: number | null
}

export interface AssetSnapshotComparisonResponse {
  comparison_mode: SnapshotComparisonMode
  current: AssetSnapshotTotals | null
  baseline: AssetSnapshotTotals | null
  delta: AssetSnapshotComparisonDelta | null
  comparison_days: number | null
  is_partial: boolean
  is_stale: boolean
  can_compare: boolean
  comparison_label: string
}

export interface NetWorthPoint {
  snapshot_date: string
  net_worth: string
}

export interface NetWorthHistoryResponse {
  items: NetWorthPoint[]
}

export interface InvestmentItem {
  product_type: string | null
  broker: string
  product_name: string
  cost_basis: string | null
  market_value: string | null
  return_rate: string | null
  pct_of_investment_total: number | null
}

export interface InvestmentSummaryResponse {
  snapshot_date: string | null
  items: InvestmentItem[]
  totals: { cost_basis: string; market_value: string }
}

export interface InsuranceContractItem {
  id: number
  snapshot_date: string
  insurer: string
  product_name: string
  contract_status: string | null
  total_paid: string | null
  contract_date: string | null
  maturity_date: string | null
}

export interface InsurancePremiumEstimate {
  period: string | null
  amount: string | null
  assumptions: string[]
  basis?: Record<string, unknown> | null
}

export interface InsuranceSummaryResponse {
  snapshot_date: string | null
  has_contract_snapshot: boolean
  missing_reason: string | null
  expected_source: string
  items: InsuranceContractItem[]
  monthly_premium_estimate: InsurancePremiumEstimate
}

export interface LoanRepaymentEstimateMetadata {
  monthly_payment_missing_reason?: string | null
  monthly_payment_estimate_basis?: string | null
  /** T085: 추정에서 뺀 첫 회차 달 */
  monthly_payment_first_installment_period?: string | null
  monthly_payment_observation_months?: string[]
  monthly_payment_estimate_window_start?: string | null
  monthly_payment_estimate_window_end?: string | null
  monthly_payment_min_observations?: number | null
}

export interface LoanItem extends LoanRepaymentEstimateMetadata {
  id?: number | null
  loan_type: string | null
  lender: string
  product_name: string
  principal: string | null
  balance: string | null
  interest_rate: string | null
  monthly_payment?: string | null
  repayment_method?: LoanRepaymentMethod | null
  monthly_payment_source?: LoanRepaymentMetadataSource | null
  repayment_method_source?: LoanRepaymentMetadataSource | null
  loan_kind?: LoanKind | null
  start_date: string | null
  maturity_date: string | null
}

export type LoanRepaymentMetadataSource =
  | 'manual'
  | 'estimated_from_linked_transactions'
  | 'calculated_from_loan_terms'
  | 'derived_from_loan_account'

export type LoanRepaymentMethod =
  | 'principal_interest'
  | 'principal_equal'
  | 'interest_only'
  | 'unknown'

export interface LoanRepaymentMetadataPatchRequest {
  monthly_payment_mode?: 'automatic'
  repayment_method_mode?: 'automatic'
  monthly_payment?: string | null
  repayment_method?: LoanRepaymentMethod | null
}

export interface LoanRepaymentMetadataResponse extends LoanRepaymentEstimateMetadata {
  id: number
  snapshot_date: string
  lender: string
  product_name: string
  monthly_payment: string | null
  repayment_method: LoanRepaymentMethod | null
  monthly_payment_source: LoanRepaymentMetadataSource | null
  repayment_method_source: LoanRepaymentMetadataSource | null
}

export interface LoanSummaryResponse {
  snapshot_date: string | null
  as_of_date?: string | null
  summary_scope?: string
  excluded_historical_count?: number
  items: LoanItem[]
  totals: { principal: string; balance: string }
}

export interface NetWorthBreakdownItem {
  side: string
  category: string
  amount: string
  ratio: number | null
}

export interface NetWorthLiabilityItem {
  id: number
  category: string
  product_name: string
  amount: string
}

export interface NetWorthBreakdownResponse {
  snapshot_date: string | null
  asset_total: string
  negative_asset_excluded_total: string
  liability_total: string
  net_worth: string
  items: NetWorthBreakdownItem[]
  /** 같은 스냅샷의 부채 행. 합이 liability_total과 같다. 자산 행은 `/assets/snapshots`에만 있다. */
  liability_items: NetWorthLiabilityItem[]
}
