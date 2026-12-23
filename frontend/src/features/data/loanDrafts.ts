import type { LoanItem, LoanRepaymentMethod } from '../../types/asset'
import type { LoanAccountCandidate, LoanKind, LoanRepaymentType } from '../../types/transaction'

export const LOAN_KIND_LABEL: Record<LoanKind, string> = {
  unknown: '미지정', overdraft: '마이너스 통장', equal_principal_interest: '원리금 균등 상환',
  equal_principal: '원금 균등 상환', bullet: '일시 원금 상환', other: '기타',
}
export const REPAYMENT_LABEL: Record<LoanRepaymentType, string> = { mixed: '원리금', interest: '이자', principal: '원금', unknown: '미정' }
export const REPAYMENT_TYPES = Object.entries(REPAYMENT_LABEL) as Array<[LoanRepaymentType, string]>
export const REPAYMENT_METHOD_LABEL: Record<LoanRepaymentMethod, string> = { principal_interest: '원리금 균등', principal_equal: '원금 균등', interest_only: '이자만', unknown: '미정' }

export function accountValue(account: LoanAccountCandidate): string {
  return account.loan_account_id !== null ? `id:${account.loan_account_id}` : `pair:${account.lender}:${account.product_name}`
}

export function accountIdFromValue(value: string): number | undefined {
  if (!value.startsWith('id:')) return undefined
  const parsed = Number(value.slice(3))
  return Number.isFinite(parsed) ? parsed : undefined
}

export type LoanDraft = { display_name_user: string; loan_kind: LoanKind; monthly_payment: string; monthly_payment_mode: 'automatic' | 'manual'; repayment_method: LoanRepaymentMethod | 'automatic' }

export function storedLoanDraft(account: LoanAccountCandidate, loan: LoanItem | undefined): LoanDraft {
  return {
    display_name_user: account.display_name_user ?? '',
    loan_kind: account.loan_kind,
    monthly_payment: loan?.monthly_payment_source === 'manual' ? loan.monthly_payment ?? '' : '',
    monthly_payment_mode: loan?.monthly_payment_source === 'manual' ? 'manual' : 'automatic',
    repayment_method: loan?.repayment_method_source === 'manual' ? loan.repayment_method ?? 'unknown' : 'automatic',
  }
}

/** 저장된 값과 다른 칸만 남긴다. 건드리지 않은 값은 보내지 않는다. */
export function changedLoanDraft(stored: LoanDraft, edits: Partial<LoanDraft> = {}): Partial<LoanDraft> {
  const changed = { ...edits }
  if (changed.display_name_user?.trim() === stored.display_name_user.trim()) delete changed.display_name_user
  if (changed.loan_kind === stored.loan_kind) delete changed.loan_kind
  if (changed.monthly_payment_mode === stored.monthly_payment_mode) delete changed.monthly_payment_mode
  if (changed.repayment_method === stored.repayment_method) delete changed.repayment_method
  const amount = changed.monthly_payment?.trim()
  const storedAmount = stored.monthly_payment.trim()
  if ((changed.monthly_payment_mode ?? stored.monthly_payment_mode) === 'automatic'
      || amount === storedAmount
      || (amount && storedAmount && Number.isFinite(Number(amount)) && Number(amount) === Number(storedAmount))) {
    delete changed.monthly_payment
  }
  return changed
}

export function hasInvalidPaymentEdit(stored: LoanDraft, edits: Partial<LoanDraft>): boolean {
  if (!('monthly_payment' in edits || 'monthly_payment_mode' in edits)) return false
  if ((edits.monthly_payment_mode ?? stored.monthly_payment_mode) === 'automatic') return false
  const amount = (edits.monthly_payment ?? stored.monthly_payment).trim()
  return !amount || !Number.isFinite(Number(amount)) || Number(amount) < 0
}
