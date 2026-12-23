import { useState } from 'react'
import { LinkCard } from './LinkCard'
import { LoanSuggestionInfo, type LoanSuggestionFields } from './LoanSuggestionInfo'
import { LoanRulePrompt, type LoanRuleTarget } from './LoanRulePrompt'
import { Button } from '../../components/ui/button'
import { Field, Select } from '../../ds/Field'
import { Meta } from '../../ds/layout'
import { toast } from '../../ds/toastStore'
import { formatSignedWon } from '../../ds/format'
import { useBulkLinkTransactionsToLoan, useReviewLoanTransactionCandidate } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { LoanAccountCandidate, LoanRepaymentType } from '../../types/transaction'
import { formatDateKo } from '../analysis/periods'
import { writeErrorMessage } from '../analysis/text'
import { loanIcon } from '../commitments/commitmentText'
import { REPAYMENT_TYPES, accountValue } from '../data/loanDrafts'

/** 대출 연결 후보 한 건 — 사람이 계좌를 골라 연결하거나 "상환 아님"으로 넘긴다. */
export function LoanCandidateCard({
  item,
  accounts,
  onLinked,
}: {
  item: { transaction_id: number; date: string; merchant: string; amount: number; effective_category_major: string } & LoanSuggestionFields
  accounts: LoanAccountCandidate[]
  onLinked?: (targets: LoanRuleTarget[]) => void
}) {
  const hasWrite = useWriteAccess()
  const link = useBulkLinkTransactionsToLoan()
  const review = useReviewLoanTransactionCandidate()
  const [accountKey, setAccountKey] = useState<string | null>(null)
  const effectiveAccountKey = accountKey ?? (item.suggested_loan_account_id ? `id:${item.suggested_loan_account_id}` : '')
  const [ruleTargets, setRuleTargets] = useState<LoanRuleTarget[]>([])
  const [repayment, setRepayment] = useState<LoanRepaymentType>('mixed')
  const controlsDisabled = !hasWrite || link.isPending || review.isPending

  async function connect() {
    const account = accounts.find((candidate) => accountValue(candidate) === effectiveAccountKey)
    if (!account) return
    try {
      const result = await link.mutateAsync({
        transaction_ids: [item.transaction_id],
        loan_account_id: account.loan_account_id,
        lender: account.loan_account_id === null ? account.lender : null,
        product_name: account.loan_account_id === null ? account.product_name : null,
        repayment_type: repayment,
        memo: null,
      })
      if (account.loan_account_id !== null) {
        const targets = [{ merchant: item.merchant, accountId: account.loan_account_id, repayment }]
        if (onLinked) onLinked(targets)
        else setRuleTargets(targets)
      }
      toast.success(`${result.updated}건을 대출에 연결했습니다`)
    } catch (error) {
      toast.error('대출에 연결하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function dismissCandidate() {
    try {
      await review.mutateAsync({
        transactionId: item.transaction_id,
        data: { review_status: 'not_candidate' },
      })
      toast.success('상환이 아닌 거래로 넘겼습니다', { description: item.merchant })
    } catch (error) {
      toast.error('넘기지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  const account = accounts.find((candidate) => accountValue(candidate) === effectiveAccountKey)
  return (
    <LinkCard name={item.merchant} detail={<Meta parts={[formatDateKo(item.date), formatSignedWon(item.amount), item.effective_category_major]} />}
      icon={loanIcon(account ? `${account.display_name} ${account.product_name}` : '', account?.loan_kind)}
      actions={<>
        <Button variant="outline" disabled={controlsDisabled || !effectiveAccountKey} onClick={() => void connect()}>연결</Button>
        <Button variant="ghost" disabled={controlsDisabled} onClick={() => void dismissCandidate()}>{review.isPending ? '처리 중…' : '상환 아님'}</Button>
      </>}
      footer={ruleTargets.length > 0 ? <LoanRulePrompt targets={ruleTargets} onClose={() => setRuleTargets([])} /> : null}>
      <div className="flex min-w-0 flex-wrap gap-2 [&_select]:min-w-0 [&_select]:max-w-full">
        <Field label="대출 계좌" className="min-w-0 flex-1 basis-32">
          <Select disabled={controlsDisabled} value={effectiveAccountKey} onChange={(event) => setAccountKey(event.target.value)}>
            <option value="">고르세요</option>
            {accounts.map((candidate) => <option key={accountValue(candidate)} value={accountValue(candidate)}>{candidate.display_name}{candidate.is_hidden ? ' (숨김)' : ''}</option>)}
          </Select>
        </Field>
        <Field label="상환 구분">
          <Select disabled={controlsDisabled} value={repayment} onChange={(event) => setRepayment(event.target.value as LoanRepaymentType)}>
            {REPAYMENT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
      </div>
      <LoanSuggestionInfo item={item} />
    </LinkCard>
  )
}
