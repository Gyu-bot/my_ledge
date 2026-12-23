import type { LoanItem, LoanKind, LoanRepaymentMethod } from '../../types/asset'

const MISSING_REASON_LABELS: Record<string, string> = {
  recalculation_required: '추정값을 다시 계산해야 합니다. 자동 추정으로 전환해 갱신하세요',
  no_linked_transactions: '집계 가능한 원화 상환 기록이 없습니다',
  insufficient_observations: '끝난 달의 상환 기록이 부족합니다',
  current_month_excluded: '진행월 거래만 있어 끝난 달의 기록을 기다립니다',
  no_observations_in_window: '산정 기간 안에 끝난 달의 상환 거래가 없습니다',
  manual_value_missing: '수동 금액이 비어 있습니다. 자동 추정으로 전환하거나 금액을 입력하세요',
}

export function monthlyPaymentSourceLabel(loan: LoanItem): string {
  if (loan.monthly_payment_source === 'manual') return '수동 입력'
  if (loan.monthly_payment_source === 'estimated_from_linked_transactions') return '연결 거래 자동 추정'
  if (loan.monthly_payment_source === 'calculated_from_loan_terms') return '약정 조건 계산(원리금균등)'
  return loan.monthly_payment != null ? '출처 미확인' : '자동 추정 대기'
}

export function monthlyPaymentMissingLabel(loan: LoanItem): string | null {
  if (loan.monthly_payment_missing_reason) return MISSING_REASON_LABELS[loan.monthly_payment_missing_reason] ?? '월상환액 산정 근거가 부족합니다'
  return loan.monthly_payment == null ? '연결 거래와 끝난 달의 상환 기록을 확인하세요' : null
}

export function monthlyPaymentEvidence(loan: LoanItem): string[] {
  const evidence: string[] = []
  if (loan.monthly_payment_estimate_basis) evidence.push('재계산 기준: 월 흐름표의 원화 대출 지급 순액, 환불은 기록된 달에 차감')
  if (loan.monthly_payment_estimate_basis === 'median_closed_month_linked_repayments') evidence.push('끝난 달마다 낸 순상환액의 중앙값')
  if (loan.monthly_payment_estimate_basis === 'mean_recent_three_closed_month_linked_repayments') evidence.push('상환 기록이 있는 최근 끝난 달 최대 3개월의 순상환액 평균')
  if (loan.monthly_payment_estimate_basis === 'annuity_from_loan_terms') evidence.push('끝난 달의 상환 기록이 부족해 원금·금리·시작일·만기일로 계산한 원리금균등 월상환액, 기록이 쌓이면 기록한 값으로 바뀜')
  if (loan.monthly_payment_first_installment_period) evidence.push(`${loan.monthly_payment_first_installment_period} 첫 회차는 짧은 기간 이자만 붙어 추정에서 뺌`)
  if (loan.monthly_payment_estimate_window_start && loan.monthly_payment_estimate_window_end) evidence.push(`산정 기간 ${loan.monthly_payment_estimate_window_start} ~ ${loan.monthly_payment_estimate_window_end}`)
  if (loan.monthly_payment_observation_months) evidence.push(`기록 ${loan.monthly_payment_observation_months.length}개월${loan.monthly_payment_min_observations != null ? ` / 최소 ${loan.monthly_payment_min_observations}개월` : ''}${loan.monthly_payment_observation_months.length ? ` (${loan.monthly_payment_observation_months.join(', ')})` : ''}`)
  return evidence
}

const REPAYMENT_LABEL: Record<LoanRepaymentMethod, string> = {
  principal_interest: '원리금균등',
  principal_equal: '원금균등',
  interest_only: '이자만',
  unknown: '상환 방식 미정',
}

const LOAN_KIND_LABEL: Partial<Record<LoanKind, string>> = {
  overdraft: '마이너스 통장',
  equal_principal_interest: '원리금균등',
  equal_principal: '원금균등',
  bullet: '일시 원금 상환',
  other: '기타',
}

export function loanRepaymentLabel(loan: LoanItem): string {
  if (loan.loan_kind === 'overdraft') return '마이너스 통장'
  if (loan.repayment_method && loan.repayment_method !== 'unknown') return REPAYMENT_LABEL[loan.repayment_method]
  return (loan.loan_kind && LOAN_KIND_LABEL[loan.loan_kind]) || REPAYMENT_LABEL.unknown
}
