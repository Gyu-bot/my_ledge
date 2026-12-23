import { Car, CheckCircle2, CircleAlert, CircleHelp, CircleMinus, CreditCard, House, Landmark, Link2Off, Repeat, Tag, Wallet, type LucideIcon } from 'lucide-react'
import { categoryIcon } from '../../ds/categoryIcon'
import { formatNetWon } from '../../ds/format'
import type { CellTone } from '../../ds/cells'
import type { CommitmentItem, CommitmentItemKind, CommitmentSection, ObservationState, ScheduleSlotState } from '../../types/readSurface'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { ADJUSTABILITY_SOURCE_TEXT, ADJUSTABILITY_TEXT } from '../classification/labels'

/** 한 달의 기록 상태 — 계획 3.1의 세 상태와 API의 두 상태. "미납"이라는 말은 쓰지 않는다. */
export const OBSERVATION_TEXT: Record<ObservationState, string> = {
  observed: '기록 있음',
  expected_not_observed: '주기상 있어야 하는데 기록 없음',
  unlinked_transaction_present: '거래는 있으나 연결 미확인',
  not_expected: '이 달에는 예정 없음',
  not_determinable: '판단할 기록 없음',
}

export const SHORT_OBSERVATION_TEXT: Record<ObservationState, string> = {
  observed: '기록 있음',
  expected_not_observed: '기록 없음',
  unlinked_transaction_present: '연결 미확인',
  not_expected: '예정 없음',
  not_determinable: '판단 불가',
}

export const OBSERVATION_STYLE: Record<ObservationState, { variant: 'accent' | 'warn' | 'default'; Icon: LucideIcon }> = {
  observed: { variant: 'accent', Icon: CheckCircle2 },
  expected_not_observed: { variant: 'warn', Icon: CircleAlert },
  unlinked_transaction_present: { variant: 'warn', Icon: Link2Off },
  not_expected: { variant: 'default', Icon: CircleMinus },
  not_determinable: { variant: 'default', Icon: CircleHelp },
}

export const STATE_ORDER: ObservationState[] = ['observed', 'expected_not_observed', 'unlinked_transaction_present', 'not_expected', 'not_determinable']
export const KIND_ORDER: CommitmentItemKind[] = ['loan', 'installment', 'recurring']
export const KIND_TEXT: Record<CommitmentItemKind, string> = { loan: '대출', installment: '할부', recurring: '정기 지급' }

export const SECTION_TEXT: Record<CommitmentSection, { title: string; description: string }> = {
  loan: { title: '대출', description: '한 칸이 한 달, 한 줄이 한 해입니다.' },
  fixed_term: { title: '끝이 있는 약정', description: '할부, 그리고 종료일이나 횟수가 정해진 정기 지급' },
  open_ended: { title: '계속되는 약정', description: '종료일 없이 이어지는 구독과 정기 지급' },
}
export const SECTION_ORDER: CommitmentSection[] = ['loan', 'fixed_term', 'open_ended']

export const SLOT_TONE: Record<ScheduleSlotState, CellTone> = {
  linked: 'on', before_records: 'past', not_linked: 'missing', undetermined: 'empty', remaining: 'rest',
}

/** 칸 하나의 뜻. 대출은 달, 나머지는 회차로 센다. */
export function slotText(state: ScheduleSlotState, unit: 'month' | 'turn' | 'count'): string {
  switch (state) {
    case 'linked': return unit === 'month' ? '상환 거래 연결됨' : unit === 'count' ? '기록됨' : '거래 연결됨'
    case 'before_records': return '거래 기록 시작 전'
    case 'not_linked': return '연결된 거래 없음'
    case 'undetermined': return '아직 판단할 수 없음'
    default: return unit === 'month' ? '남은 기간' : '남은 회차'
  }
}

const REPAYMENT_TEXT: Record<string, string> = {
  principal_interest: '원리금균등', equal_principal_interest: '원리금균등',
  principal_equal: '원금균등', equal_principal: '원금균등',
  interest_only: '만기일시', bullet: '만기일시', overdraft: '한도 대출', revolving_loan: '한도 대출', other: '기타 상환 방식',
}

export function repaymentText(item: CommitmentItem): string {
  if (item.loan_kind === 'overdraft') return '한도 대출'
  return REPAYMENT_TEXT[item.repayment_method ?? ''] ?? REPAYMENT_TEXT[item.loan_kind ?? ''] ?? '상환 방식 기록 없음'
}

export function loanIcon(name: string, kind: string | null | undefined): LucideIcon {
  if (kind === 'overdraft') return Wallet
  if (/주택|주거|전세|담보/.test(name)) return House
  if (/자동차|차량|오토/.test(name)) return Car
  return Landmark
}

export function commitmentIcon(item: CommitmentItem): LucideIcon {
  if (item.kind === 'installment') return CreditCard
  if (item.kind === 'loan') return loanIcon(item.name, item.loan_kind)
  const icon = categoryIcon(item.category_minor ?? item.category_major)
  return icon === Tag ? Repeat : icon
}

export function burdenText(item: CommitmentItem): string {
  return item.monthly_burden == null ? '기록 없음' : formatNetWon(item.monthly_burden)
}

export function burdenBasis(item: CommitmentItem): string {
  switch (item.monthly_burden_basis) {
    case 'recorded_monthly_payment':
      if (item.monthly_burden_source === 'manual') return '대출 월 상환액 (직접 입력한 값)'
      if (item.monthly_burden_source === 'estimated_from_linked_transactions') return '저장된 자동 추정값 · 재계산 시 월 흐름표의 원화 대출 지급 순액 기준'
      if (item.monthly_burden_source === 'calculated_from_loan_terms') return '원리금균등 약정 조건(원금·금리·만기)으로 계산한 값'
      return '대출 스냅샷의 월 상환액'
    case 'plan_monthly_amount':
      return '할부 계획의 월 금액'
    case 'last_observed_closed_month':
      return item.last_observed_period ? `${formatPeriodKo(item.last_observed_period)}에 기록된 묶음 합계` : '최근 마감월에 기록된 묶음 합계'
    default:
      if (item.cycle === 'yearly' || item.cycle === 'n_times') return '매달 나가는 약정이 아니라 월 부담을 내지 않습니다'
      return '월 금액이 기록되지 않았습니다'
  }
}

export function countText(item: CommitmentItem): string {
  if (item.kind === 'installment' && item.total_count != null) {
    return item.remaining_count != null ? `남은 회차 ${item.remaining_count}회 / 전체 ${item.total_count}회` : `전체 ${item.total_count}회`
  }
  if (item.cycle === 'n_times' && item.total_count != null) {
    return item.remaining_count != null ? `남은 횟수 ${item.remaining_count}회 / 전체 ${item.total_count}회` : `전체 ${item.total_count}회`
  }
  return '남은 회차 기록 없음'
}

/** 할부에만: 남은 금액을 곱셈식과 함께 보인다. 기록된 잔액이 아니라 계산값이다. */
export function installmentRemainder(item: CommitmentItem): string | null {
  if (item.kind !== 'installment' || item.monthly_burden == null || !item.remaining_count) return null
  return `${formatNetWon(item.monthly_burden)} × 남은 ${item.remaining_count}회 = ${formatNetWon(item.monthly_burden * item.remaining_count)}`
}

export function endText(item: CommitmentItem): string {
  if (!item.end_date) return '종료 시점 기록 없음'
  const label = item.kind === 'loan' ? '만기' : item.kind === 'installment' ? '마지막 회차 예정일' : '종료일'
  return `${label} ${formatDateKo(item.end_date)}`
}

export function adjustabilityText(item: CommitmentItem): string {
  if (item.kind !== 'recurring') return '보호 (대출·할부는 끝날 때까지 고정)'
  if (item.adjustability === 'undecided') {
    const inherited = inheritedAdjustability(item)
    return `미정 (묶음에 기록된 값 없음)${inherited ? ` · ${inherited} (전체 기간)` : ''}`
  }
  return `${item.adjustability_label} (묶음에서 정함)`
}

/** 묶음 자체는 미정이지만 카테고리 묶음에서 거래별로 정해진 값이 있을 때. */
export function inheritedAdjustability(item: CommitmentItem): string | null {
  if (item.kind !== 'recurring' || item.adjustability !== 'undecided') return null
  const parts = (['protected', 'adjustable'] as const).flatMap((value) =>
    item.category_commitment_member_counts?.[value] ? [`${ADJUSTABILITY_TEXT[value]} ${item.category_commitment_member_counts[value]}건`] : [])
  return parts.length ? `${ADJUSTABILITY_SOURCE_TEXT.category_commitment} ${parts.join(', ')}` : null
}

export function editLink(item: CommitmentItem): { to: string; label: string } {
  if (item.kind === 'loan') return { to: '/cleanup/loans', label: '대출 연결에서 열기' }
  if (item.kind === 'installment') return { to: '/cleanup/installments', label: '할부 연결에서 열기' }
  return { to: `/cleanup/recurring${item.source_id != null ? `?edit=${item.source_id}` : ''}`, label: item.needs_attribute_confirmation ? '주기·금액 확인하기' : '정기 지급 고치기' }
}
