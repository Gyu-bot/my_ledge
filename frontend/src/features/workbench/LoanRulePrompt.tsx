import { writeErrorMessage } from '../analysis/text'
import { Button } from '../../components/ui/button'
import { toast } from '../../ds/toastStore'
import { useLoanAccounts, useLoanMerchantRules, useUpsertLoanMerchantRule } from '../../hooks/useTransactions'
import type { LoanRepaymentType } from '../../types/transaction'

export interface LoanRuleTarget { merchant: string; accountId: number; repayment: LoanRepaymentType }

export function LoanRulePrompt({ targets, onClose }: { targets: LoanRuleTarget[]; onClose: () => void }) {
  const rules = useLoanMerchantRules()
  const accounts = useLoanAccounts({ include_hidden: true })
  const upsert = useUpsertLoanMerchantRule()
  const pending = targets.filter((target, index) => target.merchant.trim() && !targets.slice(0, index).some((previous) => previous.merchant === target.merchant)
    && !rules.data?.items.some((rule) => rule.match_field === 'merchant' && rule.merchant === target.merchant))
  if (!pending.length || !rules.data) return null
  async function save(target: LoanRuleTarget) {
    try {
      await upsert.mutateAsync({ merchant: target.merchant, match_field: 'merchant', loan_account_id: target.accountId, repayment_type: target.repayment, memo: null })
      toast.success('거래처 규칙을 추가했습니다')
    } catch (error) { toast.error('규칙 저장 실패', { description: writeErrorMessage(error) }) }
  }
  const conflicting = (target: LoanRuleTarget) => targets.some((other) => other.merchant === target.merchant && other.accountId !== target.accountId)
  return (
    <div role="status" className="mt-3 grid gap-2 rounded-lg bg-accent-bg p-4 text-label">
      <p>연결했습니다. 앞으로 같은 거래처의 거래도 이 계좌에 연결하도록 규칙을 만들 수 있습니다.</p>
      {pending.map((target) => (
        <div key={target.merchant} className="flex flex-wrap items-center gap-2">
          <span>{target.merchant} → {accounts.data?.items.find((account) => account.loan_account_id === target.accountId)?.display_name ?? '선택한 계좌'}</span>
          <Button size="sm" variant="outline" disabled={upsert.isPending || conflicting(target)} onClick={() => void save(target)}>이 거래처로 규칙 추가</Button>
        </div>
      ))}
      {targets.some(conflicting) ? <p className="text-warn">같은 거래처를 서로 다른 계좌에 연결했습니다. 아래 연결 규칙에서 맞춰 볼 곳을 직접 정하세요.</p> : null}
      <Button size="sm" variant="ghost" className="justify-self-start" onClick={onClose}>닫기</Button>
    </div>
  )
}
