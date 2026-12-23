import { useState, type FormEvent } from 'react'
import { Plus } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Field, Select, TextInput } from '../../ds/Field'
import { Panel, Section } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { useApplyLoanMerchantRules, useLoanAccounts, useLoanMerchantRules, useUpsertLoanMerchantRule } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { LoanMerchantRuleMatchField, LoanRepaymentType } from '../../types/transaction'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { REPAYMENT_LABEL, REPAYMENT_TYPES } from './loanDrafts'

const FIELD_TEXT: Record<LoanMerchantRuleMatchField, string> = { merchant: '거래처', description: '원본 설명' }

export function LoanRulesSection() {
  const hasWrite = useWriteAccess()
  const accounts = useLoanAccounts()
  const rules = useLoanMerchantRules()
  const upsert = useUpsertLoanMerchantRule()
  const apply = useApplyLoanMerchantRules()
  const [creating, setCreating] = useState(false)
  const [matchField, setMatchField] = useState<LoanMerchantRuleMatchField>('merchant')
  const [matchValue, setMatchValue] = useState('')
  const [accountId, setAccountId] = useState('')
  const [repayment, setRepayment] = useState<LoanRepaymentType>('mixed')

  async function save(event: FormEvent) {
    event.preventDefault()
    const parsed = Number(accountId)
    if (!matchValue.trim() || !accountId || !Number.isFinite(parsed)) return
    try {
      await upsert.mutateAsync({ merchant: matchValue.trim(), match_field: matchField, loan_account_id: parsed, repayment_type: repayment, memo: null })
      setMatchValue('')
      setAccountId('')
      setCreating(false)
      toast.success('대출 연결 규칙을 저장했습니다')
    } catch (error) {
      toast.error('규칙을 저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function applyAll() {
    try {
      const result = await apply.mutateAsync()
      toast.success(`규칙으로 ${result.updated}건을 연결했습니다`)
    } catch (error) {
      toast.error('규칙을 적용하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  const items = rules.data?.items ?? []
  return (
    <Section level={3} title="연결 규칙" description="거래처나 원본 설명이 똑같은 거래를 정한 대출에 연결합니다. 직접 연결한 거래는 바꾸지 않습니다."
      action={<>
        <Button variant="outline" disabled={!hasWrite || apply.isPending || !items.length} onClick={() => void applyAll()}>{apply.isPending ? '적용 중…' : '지금 거래에 적용'}</Button>
        {creating ? null : <Button variant="outline" disabled={!hasWrite} onClick={() => setCreating(true)}><Plus aria-hidden="true" className="size-4" />규칙 만들기</Button>}
      </>}>
      {creating ? (
        <Panel className="p-4 md:p-5">
          <form aria-label="대출 연결 규칙 만들기" onSubmit={(event) => void save(event)} className="grid gap-3 sm:grid-cols-2 [&_input]:min-w-0 [&_select]:min-w-0">
            <Field label="맞춰 볼 곳"><Select value={matchField} onChange={(event) => setMatchField(event.target.value as LoanMerchantRuleMatchField)}><option value="merchant">거래처</option><option value="description">원본 설명</option></Select></Field>
            <Field label="똑같아야 하는 글자"><TextInput value={matchValue} onChange={(event) => setMatchValue(event.target.value)} /></Field>
            <Field label="대출 계좌"><Select value={accountId} onChange={(event) => setAccountId(event.target.value)}><option value="">고르세요</option>{accounts.data?.items.map((account) => account.loan_account_id === null ? null : <option key={account.loan_account_id} value={account.loan_account_id}>{account.display_name}</option>)}</Select></Field>
            <Field label="상환 성격"><Select value={repayment} onChange={(event) => setRepayment(event.target.value as LoanRepaymentType)}>{REPAYMENT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setCreating(false)}>취소</Button>
              <Button type="submit" disabled={!hasWrite || !matchValue.trim() || !accountId || upsert.isPending}>규칙 저장</Button>
            </div>
          </form>
        </Panel>
      ) : null}
      {rules.isLoading ? <ListSkeleton rows={2} /> : rules.error ? (
        <ErrorState message={loadErrorMessage(rules.error)} onRetry={() => void rules.refetch()} />
      ) : items.length === 0 ? <Panel className="p-5"><EmptyState message="아직 만든 규칙이 없습니다." /></Panel> : (
        <Panel><ul aria-label="대출 연결 규칙">
          {items.map((rule) => (
            <li key={rule.id} className="flex items-center justify-between gap-3 border-t border-ui-border px-4 py-3 first:border-t-0 md:px-[18px]">
              <div className="min-w-0"><h4 className="break-words text-label font-medium">{FIELD_TEXT[rule.match_field]} ‘{rule.merchant}’</h4><p className="text-caption text-muted-foreground">{rule.display_name}에 연결</p></div>
              <Badge>{REPAYMENT_LABEL[rule.repayment_type]}</Badge>
            </li>
          ))}
        </ul></Panel>
      )}
    </Section>
  )
}
