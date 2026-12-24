import type { MonthlyProjection } from './incomeProjection'
// /api/v1/read/commitments, /api/v1/read/data-status (T060) — 화면이 쓰는 부분만.
// backend/app/schemas/read_surface.py

import type { ExcludedCurrencyItem, MonthStatus, ReadStatusReason, SnapshotAsOf, SpendCubeQuery } from './metrics'
import type { AdjustabilityValue } from './nature'

export type ReadStatus = 'ok' | 'classification_incomplete' | 'no_transactions' | 'not_imported' | 'query_failed'

export interface ReadAsOf {
  transaction_as_of: string | null
  first_transaction_date: string | null
  last_closed_period: string | null
  in_progress_period: string | null
  snapshot_as_of: SnapshotAsOf
}

export interface ReadPeriodState {
  period: string
  coverage: 'imported' | 'not_imported'
  coverage_label: string
  data_coverage: 'full' | 'partial' | 'no_transactions_observed' | 'outside_data'
  data_coverage_label: string
  data_coverage_reasons: Array<'first_month_starts_mid_month' | 'data_ends_before_month_end'>
  month_status: MonthStatus | null
  status: ReadStatus
  status_label: string
  transaction_count: number
  total_outflow: number
  adjustability_undecided_total: number
  adjustability_undecided_share: number | null
}

interface ReadEnvelope {
  surface: string
  surface_label: string
  status: ReadStatus
  status_label: string
  status_reasons: ReadStatusReason[]
  as_of: ReadAsOf
  basis: { definition: string; scope: string; rules: Record<string, string>; assumptions: string[] }
}

export type ObservationState =
  | 'observed'
  | 'expected_not_observed'
  | 'unlinked_transaction_present'
  | 'not_expected'
  | 'not_determinable'

export interface CommitmentObservation {
  period: string
  state: ObservationState
  state_label: string
  reason: string
  reason_label: string
  observed_amount: number
  observed_transaction_count: number
  transaction_ids: number[]
}

export type CommitmentItemKind = 'loan' | 'installment' | 'recurring'

export type CommitmentSection = 'loan' | 'fixed_term' | 'open_ended'
export type ScheduleSlotState = 'linked' | 'before_records' | 'not_linked' | 'undetermined' | 'remaining'
export type ScheduleUnavailableReason =
  | 'revolving_loan'
  | 'loan_dates_not_recorded'
  | 'loan_dates_not_usable'
  | 'start_not_recorded'
  | 'cycle_not_recorded'
  | 'count_not_recorded'

export interface CommitmentSchedule {
  basis: 'loan_term' | 'installment_plan' | 'recurring_dates' | 'recorded_count' | 'none'
  basis_label: string
  unavailable_reason: ScheduleUnavailableReason | null
  first_period: string | null
  last_period: string | null
  total_count: number | null
  elapsed_count: number | null
  remaining_count: number | null
  counts_by_state: Partial<Record<ScheduleSlotState, number>>
  slots: Array<{ number: number; period: string | null; state: ScheduleSlotState }>
}

export interface CommitmentHistory {
  months: Array<{ period: string; amount: number; transaction_count: number }>
  schedule: CommitmentSchedule | null
}

export interface CommitmentSectionTotal {
  section: CommitmentSection
  label: string
  monthly_burden: number
  included_count: number
  no_amount_count: number
  unknown_count: number
  ended_count: number
}

export interface CommitmentItem {
  section: CommitmentSection
  category_major: string | null
  category_minor: string | null
  loan_kind: string | null
  repayment_method: string | null
  loan_balance: number | null
  loan_balance_as_of: string | null
  /** 연 %. 잔액과 같은 스냅샷의 기록값, 없으면 null (T096) */
  loan_interest_rate: number | null
  history: CommitmentHistory | null
  attributes_confirmed_at: string | null
  needs_attribute_confirmation: boolean
  commitment_key: string
  kind: CommitmentItemKind
  kind_label: string
  source_id: number | null
  name: string
  lifecycle: 'active' | 'ended' | 'unknown'
  lifecycle_label: string
  lifecycle_detail: string | null
  cycle: 'monthly' | 'yearly' | 'n_times' | null
  cycle_label: string
  monthly_burden: number | null
  monthly_burden_basis: 'recorded_monthly_payment' | 'plan_monthly_amount' | 'last_observed_closed_month' | 'not_available'
  monthly_burden_basis_label: string
  monthly_burden_source: string | null
  start_date: string | null
  end_date: string | null
  total_count: number | null
  remaining_count: number | null
  linked_count: number | null
  adjustability: 'protected' | 'adjustable' | 'undecided'
  adjustability_label: string
  adjustability_basis: string
  category_commitment_member_counts: Partial<Record<AdjustabilityValue, number>>
  last_observed_period: string | null
  last_observed_amount: number | null
  observation: CommitmentObservation
}

export interface ReadCommitmentsResponse extends ReadEnvelope {
  data: {
    period: string | null
    period_month_status: MonthStatus | null
    totals: Record<string, number>
    counts_by_state: Record<string, number>
    section_totals: CommitmentSectionTotal[]
    pending_confirmation_count: number
    items: CommitmentItem[]
  }
}

export interface DailyFlowItem {
  date: string
  income: number
  outflow: number
  loan_outflow: number
  one_off_outflow: number
  net: number
  cumulative_net: number
}

export interface ReadDailyFlowResponse extends ReadEnvelope {
  data: {
    period: string | null
    period_month_status: MonthStatus | null
    recorded_through: string | null
    items: DailyFlowItem[]
  }
}

export interface SnapshotKindStatus {
  kind: keyof SnapshotAsOf
  kind_label: string
  as_of: string | null
  days_before_transaction_as_of: number | null
}

export interface ClassificationCompleteness {
  adjustability_undecided_total: number
  adjustability_undecided_transaction_count: number
  total_outflow: number
  adjustability_undecided_share: number | null
  adjustability_decided_share: number | null
  uncategorized_expense_total: number
  uncategorized_expense_transaction_count: number
  installment_link_unconfirmed_transaction_count: number
  commitments_without_cycle: number
  commitments_without_adjustability: number
}

export interface ReadDataStatusResponse extends ReadEnvelope {
  data: {
    transaction_coverage: {
      first_transaction_date?: string | null
      transaction_as_of?: string | null
      first_period?: string | null
      last_period?: string | null
      imported_period_count?: number | null
    }
    closed_periods: string[]
    in_progress_period: string | null
    snapshots: SnapshotKindStatus[]
    classification: ClassificationCompleteness
    coverage_gaps: Array<{ period: string; status: 'no_transactions'; status_label: string }>
    periods: ReadPeriodState[]
    excluded_currency: ExcludedCurrencyItem[]
    non_krw_transaction_count: number
  }
}

export interface ReadMonthProjectionResponse extends ReadEnvelope {
  as_of: ReadAsOf & { transaction_as_of_basis: 'max_effective_transaction_date' }
  data: MonthlyProjection
}

interface ReadClassificationState {
  adjustability_undecided_total: number
  total_outflow: number
  adjustability_undecided_share: number | null
  complete: boolean
  adjustability_undecided_transaction_count: number
  adjustability_undecided_gross_total: number
  expense_gross_total: number
  adjustability_undecided_gross_share: number | null
}

interface CanonicalReadEnvelope extends ReadEnvelope {
  read_surface_version: string
  questions: ('Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6')[]
  period_scope: {
    start_period: string | null
    end_period: string | null
    periods: (ReadPeriodState & Omit<ReadClassificationState, 'complete'>)[]
  } | null
  classification: ReadClassificationState | null
  basis: ReadEnvelope['basis'] & { field_scopes: Record<string, string> }
  labels: Record<string, string>
}

export type ReadSpendCubeQuery = Omit<SpendCubeQuery, 'flow_row'> & {
  flow_row?: Exclude<SpendCubeQuery['flow_row'], 'income_undetermined' | 'transfer_undetermined' | 'other_type'>
}

export interface ReadSpendCubeResponse extends CanonicalReadEnvelope {
  data: Omit<import('./metrics').SpendCubeResponse, 'contract'> & {
    filters: Record<string, string>
    row_count: number
    returned_count: number
    truncated: boolean
  }
}

export type ContributionLists = 'both' | 'monthly' | 'twelve_month'
export type ReadContributionQuery = import('./metrics').ContributionQuery & { lists?: ContributionLists }

export interface ContributionListSummary {
  requested: boolean
  total_count: number
  returned_count: number
  truncated: boolean
  returned_change_amount_sum: number
  not_returned_change_amount_sum: number
  returned_target_amount_sum: number
  not_returned_target_amount_sum: number
  items_without_change_count: number
}

export interface ReadContributionsResponse extends CanonicalReadEnvelope {
  data: Omit<import('./metrics').ContributionResponse, 'contract' | 'level' | 'adjustability' | 'ordering'> & {
    level: string
    adjustability: string
    ordering: string
    lists: ContributionLists
    items_summary: ContributionListSummary | null
    twelve_month_items_summary: ContributionListSummary | null
    sum_item_changes: number | null
    non_additive_gap: number | null
  }
}

export interface ReadHygieneSummaryResponse extends CanonicalReadEnvelope {
  data: {
    items: {
      key: 'adjustability_undecided' | 'uncategorized_major' | 'installment_link_unconfirmed'
        | 'recurring_confirmation_pending' | 'transfer_purpose_undecided'
        | 'loan_repayment_metadata_missing' | 'asset_liquidity_metadata_missing'
      label: string
      unit: 'transaction' | 'commitment' | 'loan' | 'asset'
      unit_label: string
      count: number
      amount: number | null
      gross_amount: number | null
      amount_basis: string | null
      as_of: string | null
      route: string
      description: string
    }[]
  }
}
