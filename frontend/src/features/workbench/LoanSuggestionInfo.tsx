import { Badge } from '../../ds/Badge'
import type { LoanTransactionMappingItem } from '../../types/transaction'

const REASONS: Record<string, string> = {
  same_payment_method: '출금 수단 일치', within_day_window: '납부일 ±3일',
  amount_within_band: '최근 금액대 ±15%', merchant_seen: '거래처·원문 이력 일치',
  registered_rule: '사람이 등록한 규칙', multiple_accounts: '여러 계좌에 일치',
}

export type LoanSuggestionFields = Pick<LoanTransactionMappingItem, 'suggested_loan_account_id' | 'suggestion_basis' | 'suggestion_confidence' | 'suggestion_reasons' | 'suggestion_ambiguous'>

/** 왜 이 계좌가 골라져 있는지. 점수가 아니라 맞은 근거를 늘어놓는다. */
export function LoanSuggestionInfo({ item }: { item: LoanSuggestionFields }) {
  if (!item.suggestion_basis) return null
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Badge variant={item.suggestion_ambiguous ? 'warn' : 'accent'}>{item.suggestion_ambiguous ? '여러 계좌 일치 · 직접 고르세요' : item.suggestion_basis === 'rule' ? '등록 규칙' : '이력 제안'}</Badge>
      {item.suggestion_reasons?.filter((reason) => reason !== 'multiple_accounts').map((reason) => <Badge key={reason}>{REASONS[reason] ?? reason}</Badge>)}
    </div>
  )
}
