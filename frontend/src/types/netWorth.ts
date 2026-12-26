// T061 재무상태 응답 — backend/app/schemas/net_worth.py
// 화면은 이 값을 그대로 보인다. 보류된(null) 값을 화면에서 다시 계산하지 않는다.

import type { MetricContract } from './metrics'

export type ReconciliationStatus =
  | 'complete'
  | 'incomplete_classification'
  | 'transactions_not_covered'
  | 'snapshot_dates_mismatched'
  | 'incomplete_snapshot_values'
  | 'no_snapshot_pair'

export type KindPairStatus = 'observed' | 'absent' | 'mismatched' | 'incomplete'
type SnapshotValueWithheldReason = 'snapshot_value_missing' | 'snapshot_not_available'
type KindChangeWithheldReason = 'snapshot_dates_mismatched' | 'snapshot_value_missing'
type ReconciliationWithheldReason = KindChangeWithheldReason | 'transactions_not_covered'

export interface ReconciliationInterval {
  start_snapshot_date: string
  end_snapshot_date: string
  /** 시작 스냅샷 다음 날 */
  transaction_start_date: string
  /** 끝 스냅샷일 (포함) */
  transaction_end_date: string
  boundary_rule: string
}

export interface NetWorthPoint {
  snapshot_date: string
  asset_total: number
  liability_total: number
  net_worth: number
  negative_asset_excluded_total: number
}

export interface SnapshotKindPair {
  kind: 'loans' | 'investments'
  pair_status: KindPairStatus
  start_as_of: string | null
  end_as_of: string | null
  start_value: number | null
  end_value: number | null
  start_known_value_total?: number | null
  end_known_value_total?: number | null
  start_value_withheld_reason?: SnapshotValueWithheldReason | null
  end_value_withheld_reason?: SnapshotValueWithheldReason | null
  change: number | null
  change_withheld_reason?: KindChangeWithheldReason | null
  missing_value_row_count: number
  value_basis: string
}

export interface OtherKindAsOf {
  insurance_start_as_of: string | null
  insurance_end_as_of: string | null
  profile_start_as_of: string | null
  profile_end_as_of: string | null
}

export interface TransactionCoverage {
  covered: boolean
  first_transaction_date: string | null
  transaction_as_of: string | null
  periods_without_data: string[]
  non_krw_transaction_count: number
  rule: string
}

export interface TransferBreakdown {
  transfer_net: number
  investment_net: number
  savings_net: number
  investment_savings_net: number
  internal_move_net: number
  /** 이미 지출로 센 카드 대금을 카드사에 낸 이체 (T094) */
  card_payment_net: number
  /** T106 대출 원금 상환으로 정한 이체의 부호 있는 순액(이체 합계의 한 줄) */
  loan_principal_net: number
  loan_principal_sent_total: number
  loan_principal_received_total: number
  /** T106 상환액 = 보낸 쪽과 받은 쪽 중 큰 값. 대조 항목에는 쓰지 않는다 */
  loan_principal_amount: number
  undecided_net: number
  activity_total: number
  undecided_activity_total: number
  undecided_share: number | null
  netting_rule: string
}

export interface ReconciliationFlow {
  income_total: number
  total_outflow: number
  committed_loan_total: number
  residual: number
  adjustability_undecided_total: number
  transaction_count: number
}

export interface ReconciliationItems {
  net_worth_change: number
  residual: number | null
  loan_balance_decrease: number | null
  investment_valuation_change: number | null
  unexplained_difference: number | null
  investment_value_change: number | null
  unexplained_share_of_change: number | null
  unexplained_share_withheld_reason: 'net_worth_change_zero' | 'unexplained_not_computable' | null
  investment_valuation_change_provisional: boolean
  investment_valuation_change_provisional_reason: string | null
  investment_net_transfer_in: number
  withheld_reasons?: Partial<Record<
    'loan_balance_decrease' | 'investment_value_change' | 'investment_valuation_change' | 'unexplained_difference',
    ReconciliationWithheldReason
  >>
}

export interface NetWorthReconciliationResponse {
  status_note: string
  status: ReconciliationStatus
  status_reasons: string[]
  identity: string
  interval: ReconciliationInterval | null
  net_worth_start: NetWorthPoint | null
  net_worth_end: NetWorthPoint | null
  kinds: SnapshotKindPair[]
  other_kinds: OtherKindAsOf | null
  transactions: TransactionCoverage | null
  flow: ReconciliationFlow | null
  transfers: TransferBreakdown | null
  items: ReconciliationItems | null
  contract: MetricContract
}

export interface SnapshotIntervalItem {
  start_snapshot_date: string
  end_snapshot_date: string
  status: ReconciliationStatus
  net_worth_change: number
  unexplained_difference: number | null
  unexplained_difference_withheld_reason?: ReconciliationWithheldReason | null
  transfer_undecided_share: number | null
}

export interface SnapshotDatesByKind {
  assets: string[]
  loans: string[]
  investments: string[]
  insurance: string[]
  profile: string[]
}

export interface SnapshotIntervalsResponse {
  snapshot_dates: SnapshotDatesByKind
  /** 이어지는 자산 스냅샷 쌍, 최근 것 먼저 */
  intervals: SnapshotIntervalItem[]
  interval_rule: string
}

/** 달 단위 순자산 구간 (T092). 앞선 달의 마지막 스냅샷에서 그 달의 마지막 스냅샷까지. 최신순. */
export interface NetWorthMonth {
  period: string
  /** 스냅샷이 없어 함께 묶인 달까지, 이른 달부터 */
  covers_periods: string[]
  start_snapshot_date: string
  end_snapshot_date: string
  start_days_before_month_end: number
  end_days_before_month_end: number
  far_from_month_end: boolean
  net_worth_start: number
  net_worth_end: number
  net_worth_change: number
}

export interface NetWorthMonthsResponse {
  months: NetWorthMonth[]
  last_closed_period: string | null
  far_from_month_end_days: number
  month_rule: string
}

export type EmergencyFundStatus = 'complete' | 'incomplete_classification' | 'no_baseline' | 'no_asset_snapshot'

export interface EmergencyFundBaseline {
  method: 'median_of_recent_closed_months'
  months_requested: number
  periods: string[]
  month_count: number
  status: 'full' | 'fewer_than_requested' | 'none'
  limited_by: 'data_start' | 'baseline_start_date' | null
  baseline_start_date: string | null
  skipped_periods: string[]
  last_closed_period: string | null
}

export interface EmergencyFundResponse {
  status: EmergencyFundStatus
  status_reasons: string[]
  formula: string
  asset_snapshot_date: string | null
  cash_like_total: number | null
  cash_like_name_rule_total: number | null
  cash_like_basis: string
  monthly_protected_outflow: number | null
  monthly_adjustability_undecided_outflow: number | null
  adjustability_undecided_share: number | null
  adjustability_undecided_transaction_count?: number
  emergency_fund_months: number | null
  /** 같은 기준 달의 평소 지출(일회성 제외) 중앙값과 그것으로 나눈 달 수 (T095) */
  monthly_ongoing_outflow: number | null
  ongoing_fund_months: number | null
  ongoing_formula: string
  baseline: EmergencyFundBaseline
  legacy_surface: string
  contract: MetricContract
}
