// T056 두 축(지급 형태 · 조정 가능성) API — backend/app/schemas/nature_axes.py

export type AdjustabilityValue = 'protected' | 'adjustable'
export type ResolvedAdjustability = AdjustabilityValue | 'undecided' | 'not_applicable'
export type AdjustabilitySource =
  | 'fixed_loan'
  | 'fixed_installment'
  | 'transaction'
  | 'commitment'
  | 'category_commitment'
  | 'category_default'
  | 'none'
  | 'not_applicable'
export type PaymentForm = 'committed' | 'ad_hoc' | 'not_applicable'
export type CommitmentKind = 'loan' | 'installment' | 'recurring'
export type MerchantMatch = 'exact' | 'prefix' | 'contains'
export type CommitmentScope = 'merchant' | 'category'
export type CommitmentCycle = 'monthly' | 'yearly' | 'n_times'
export type CommitmentAmountKind = 'fixed' | 'variable'
export type NatureOrigin = 'migration' | 'user' | 'legacy_edit'
export type MembershipMode = 'rule' | 'explicit' | 'excluded'
export type MembershipAction = 'add' | 'remove' | 'restore'
export type RecurringCandidateReviewStatus = 'pending' | 'dismissed'

export interface RecurringRenamedCandidate {
  candidate_key: string
  commitment_id: number
  commitment_name: string
  merchant: string
  payment_method: string
  transaction_ids: number[]
  transactions: { transaction_id: number; date: string; merchant: string; amount: number }[]
  review_status: RecurringCandidateReviewStatus
  evidence: {
    reference_payment_method: string
    reference_amount_median: number
    candidate_amount_median: number
    amount_diff_pct: number
    reference_day_of_month: number
    max_day_diff: number
    last_member_date: string
    observed_count: number
    /** 왜 후보로 올라왔는지 (T097) */
    match_basis: 'similar_name' | 'continued_monthly'
    match_basis_label: string
    summary: string
  }
}

export interface RecurringRenamedCandidateList {
  items: RecurringRenamedCandidate[]
  dismissed_count: number
}

export interface RecurringRenamedCandidateReview {
  commitment_id: number
  review_status: RecurringCandidateReviewStatus
}

export type TransactionMembershipRequest =
  | { mode: 'explicit'; commitment_id: number }
  | { mode: 'rule' | 'excluded' }

export interface RecurringMembershipTransaction {
  transaction_id: number
  date: string
  merchant: string
  description: string
  effective_category_major: string
  effective_category_minor: string | null
  payment_method: string | null
  amount: number
}

export interface RecurringCommitmentMembers {
  commitment_id: number
  member_transaction_count: number
  members: (RecurringMembershipTransaction & {
    commitment_match: 'rule' | 'explicit'
    outside_period: boolean
    membership_eligible: boolean
    adjustability: ResolvedAdjustability
    adjustability_source: AdjustabilitySource
  })[]
  excluded_count: number
  excluded: RecurringMembershipTransaction[]
  overlap_count: number
  overlaps: (RecurringMembershipTransaction & {
    rule_winner_id: number
    rule_winner_label: string
    resolved_commitment_id: number | null
  })[]
}

export interface CategoryAdjustabilityDefault {
  id: number
  category_major: string
  category_minor: string | null
  adjustability: AdjustabilityValue
  created_at: string
  updated_at: string
}

export interface CategoryAdjustabilityDefaultRequest {
  category_major: string
  category_minor: string | null
  adjustability: AdjustabilityValue
}

export interface RecurringCommitment {
  id: number
  label: string | null
  match_scope: CommitmentScope
  merchant_match: MerchantMatch
  merchant: string | null
  category_major: string
  category_minor: string | null
  cycle: CommitmentCycle | null
  total_count: number | null
  amount_kind: CommitmentAmountKind | null
  adjustability: AdjustabilityValue | null
  start_date: string | null
  end_date: string | null
  origin: NatureOrigin
  memo: string | null
  attributes_confirmed_at: string | null
  needs_attribute_confirmation: boolean
  observed_transaction_count: number
  first_observed_date: string | null
  last_observed_date: string | null
  low_observation: boolean
  member_transaction_count: number
  first_member_date: string | null
  last_member_date: string | null
  created_at: string
  updated_at: string
}

export interface RecurringCommitmentAttributes {
  label: string | null
  cycle: CommitmentCycle | null
  total_count: number | null
  amount_kind: CommitmentAmountKind | null
  adjustability: AdjustabilityValue | null
  start_date: string | null
  end_date: string | null
  memo: string | null
}

export interface RecurringCommitmentCreateRequest extends RecurringCommitmentAttributes {
  match_scope: CommitmentScope
  merchant_match?: MerchantMatch
  merchant: string | null
  category_major: string
  category_minor: string | null
}

export type RecurringCommitmentUpdateRequest = Partial<RecurringCommitmentCreateRequest> & { confirm_attributes?: boolean }

export interface NatureLevels {
  fixed: AdjustabilityValue | null
  transaction: AdjustabilityValue | null
  commitment: AdjustabilityValue | null
  category_commitment: AdjustabilityValue | null
  category_default: AdjustabilityValue | null
}

export interface NatureCommitmentRef {
  id: number
  match: 'rule' | 'explicit'
  label: string | null
  match_scope: CommitmentScope
  merchant_match: MerchantMatch
  merchant: string | null
  category_major: string
  category_minor: string | null
  cycle: CommitmentCycle | null
  amount_kind: CommitmentAmountKind | null
  start_date: string | null
  end_date: string | null
}

export interface TransactionNature {
  transaction_id: number
  effective: boolean
  type: string
  date: string
  merchant: string
  effective_category_major: string
  effective_category_minor: string | null
  payment_form: PaymentForm | null
  commitment_kind: CommitmentKind | null
  loan_account_id: number | null
  installment_plan_id: number | null
  commitment: NatureCommitmentRef | null
  inherited_category_commitment: NatureCommitmentRef | null
  adjustability: ResolvedAdjustability | null
  adjustability_source: AdjustabilitySource | null
  levels: NatureLevels
  excluded_from_commitments: boolean
  membership_mode: MembershipMode
  membership_eligible: boolean
  explicit_commitment_id: number | null
  outside_period: boolean
  matching_rule_commitments: NatureCommitmentRef[]
  installment_link_unconfirmed: boolean
  necessity_conflict: boolean
}

// T061 이체 목적 (거래 한 건)
export type TransferPurposeValue = 'investment' | 'savings' | 'internal_move' | 'card_payment' | 'loan_principal'

export type TransferPurposeSource = 'transaction' | 'rule_merchant' | 'rule_category' | 'none'

export interface TransferPurposeDetail {
  transaction_id: number
  effective: boolean
  purpose: TransferPurposeValue | 'undecided' | null
  purpose_source: TransferPurposeSource | null
}

// T061 이체 목적 규칙 — 사람이 거래처나 카테고리 단위로 정한다 (backend/app/schemas/transfer_purpose.py)
export type TransferRuleScope = 'merchant' | 'category'
/** 규칙이 걸리는 방향: 모두 | 보낸 이체(금액 < 0) | 받은 이체(금액 > 0) (T106) */
export type TransferRuleDirection = 'any' | 'sent' | 'received'

export interface TransferPurposeRule {
  id: number
  match_scope: TransferRuleScope
  merchant: string | null
  category_major: string | null
  category_minor: string | null
  direction: TransferRuleDirection
  purpose: TransferPurposeValue
  label: string | null
  memo: string | null
  /** 지금 이 규칙으로 목적이 정해진 유효 이체 건수 */
  matched_transfer_count: number
  created_at: string
  updated_at: string
}

export interface TransferPurposeRuleCreateRequest {
  match_scope: TransferRuleScope
  merchant?: string | null
  category_major?: string | null
  category_minor?: string | null
  /** 비우면 any */
  direction?: TransferRuleDirection
  purpose: TransferPurposeValue
  label?: string | null
  memo?: string | null
}

export type TransferPurposeRuleUpdateRequest = Partial<TransferPurposeRuleCreateRequest>

export interface RecurringMergeSuggestion {
  ids: number[]
  suggested_prefix: string
  target_id: number
}

export interface RecurringCommitmentMergeRequest {
  target_id: number
  source_ids: number[]
  merchant_match?: MerchantMatch
  merchant?: string
}

export interface BulkAdjustabilityRequest {
  transaction_ids: number[]
  adjustability: AdjustabilityValue | null
}

export interface BulkTransferPurposeRequest {
  transaction_ids: number[]
  purpose: TransferPurposeValue | null
}

export interface BulkTransactionEditResponse {
  transaction_ids: number[]
  changed_count: number
}

export interface BulkTransactionEditRejection {
  transaction_id: number
  reason_code: 'not_found' | 'inactive' | 'not_krw' | 'wrong_type' | 'loan_linked' | 'installment_linked' | 'fully_allocated_refund'
  detail: string
}
