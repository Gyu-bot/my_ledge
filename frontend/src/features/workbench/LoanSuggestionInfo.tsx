import { InfoTooltip } from '../../components/ui/info-tooltip'
import type { LoanTransactionMappingItem } from '../../types/transaction'

const REASONS: Record<string, string> = {
  same_payment_method: '출금 수단 일치', within_day_window: '납부일 ±3일',
  amount_within_band: '최근 금액대 ±15%', merchant_seen: '거래처·원문 이력 일치',
  registered_rule: '거래처나 원문 일치',
}

export type LoanSuggestionFields = Pick<LoanTransactionMappingItem, 'suggested_loan_account_id' | 'suggestion_basis' | 'suggestion_confidence' | 'suggestion_reasons' | 'suggestion_ambiguous'>

/** 왜 이 계좌가 골라져 있는지. 점수가 아니라 맞은 근거를 늘어놓는다. */
export function LoanSuggestionInfo({ item }: { item: LoanSuggestionFields }) {
  if (!item.suggestion_basis) return null
  const reasons = item.suggestion_reasons?.filter((reason) => reason !== 'multiple_accounts').map((reason) => REASONS[reason] ?? reason) ?? []
  const why = item.suggestion_ambiguous ? '! 맞는 계좌가 여러 개입니다. 직접 고르세요' : item.suggestion_basis === 'rule' ? '등록한 규칙과 같음' : '이전 연결과 같음'
  return (
    <p className={item.suggestion_ambiguous ? 'flex items-center gap-0.5 text-caption text-warn' : 'flex items-center gap-0.5 text-caption text-muted-foreground'}>
      {why}<InfoTooltip label={why} content={reasons.length > 0 ? reasons.join(', ') : undefined} />
    </p>
  )
}
