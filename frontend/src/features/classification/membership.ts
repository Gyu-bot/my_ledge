import type { MerchantMatch } from '../../types/nature'
import { writeErrorMessage } from '../analysis/text'
import { categoryText } from './labels'

export function merchantRuleError(mode: MerchantMatch, merchant: string): string | null {
  if (!merchant.trim()) return '거래처 단위로 묶으려면 거래처 이름이 필요합니다.'
  if (mode !== 'exact' && [...merchant.replace(/\s/g, '')].length < 2) {
    return '시작 또는 포함할 글자는 공백을 빼고 2글자 이상 입력하세요.'
  }
  return null
}

export function recurringCommitmentName(item: {
  label: string | null
  merchant: string | null
  category_major: string
  category_minor: string | null
}): string {
  return item.label || [item.merchant, categoryText(item.category_major, item.category_minor)].filter(Boolean).join(' · ')
}

const REJECTION_TEXT = new Map([
  ['not_found', '거래를 찾을 수 없음'],
  ['inactive', '삭제·병합·교체로 비활성인 거래'],
  ['not_expense', '지출 거래가 아님'],
  ['not_krw', '원화 거래가 아님'],
  ['loan_linked', '대출에 연결된 거래'],
  ['installment_linked', '할부에 연결된 거래'],
  ['one_off_member', '일회성 묶음에 속한 거래'],
  ['not_member', '현재 이 묶음에 속하지 않는 거래'],
  ['not_excluded_for_rule', '이 묶음의 규칙에 맞는 제외 거래가 아님'],
])

export function membershipRejections(error: unknown): { id: number; message: string }[] {
  if (!(error instanceof Error) || !error.message.startsWith('422: ')) return []
  try {
    const body: unknown = JSON.parse(error.message.slice(5))
    if (typeof body !== 'object' || body === null || !('detail' in body)) return []
    const { detail } = body
    if (typeof detail !== 'object' || detail === null || !('rejections' in detail) || !Array.isArray(detail.rejections)) return []
    return (detail.rejections as unknown[]).flatMap((entry) => {
      if (typeof entry !== 'object' || entry === null || !('transaction_id' in entry) || !('reason' in entry)) return []
      if (typeof entry.transaction_id !== 'number' || typeof entry.reason !== 'string') return []
      return [{ id: entry.transaction_id, message: REJECTION_TEXT.get(entry.reason) ?? '소속을 바꿀 수 없는 거래' }]
    })
  } catch {
    return []
  }
}

export function membershipErrorMessage(error: unknown): string {
  return membershipRejections(error).map(({ message }) => message).join(' · ') || writeErrorMessage(error)
}
