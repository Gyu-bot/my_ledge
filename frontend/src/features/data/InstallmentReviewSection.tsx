import { useState } from 'react'
import { Button } from '../../components/ui/button'
import { Field, TextInput, Toggle } from '../../ds/Field'
import { formatWon } from '../../ds/format'
import { Meta, Notice, Panel, Section } from '../../ds/layout'
import { Pagination } from '../../ds/Pagination'
import { RowsSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import {
  useAcceptInstallmentSuggestions, useCreatePlanFromCandidate, useInstallmentPlanCandidates, useInstallmentTransactionSuggestions,
  useLinkTransactionToInstallment, useReviewInstallmentCandidate, useReviewInstallmentPlanExclusion, useUnlinkInactiveTransactionFromInstallment,
} from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { InstallmentPlanCandidate, InstallmentSuggestionConflictReason, InstallmentTransactionSuggestionItem } from '../../types/transaction'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { LinkRow } from '../workbench/LinkRow'
import { InstallmentCompletionButton } from './InstallmentCompletionButton'

const PAGE_SIZE = 10

const CONFLICT_TEXT: Record<InstallmentSuggestionConflictReason, string> = {
  installment_number_already_linked: '이미 다른 거래가 연결된 회차입니다',
  ambiguous_plan_match: '여러 계획과 맞습니다. 이 계획이 맞을 때만 연결하세요',
  competing_transactions: '같은 회차에 맞는 다른 거래가 있습니다. 이 거래가 맞을 때만 연결하세요',
  inactive_installment_link: '지금은 할부로 세지 않는 거래의 연결이 남아 있습니다',
}
/** 어느 쪽이 맞는지만 모르는 추천. 일괄 연결에서는 빠지지만 사람이 하나를 골라 연결할 수 있다. */
const CHOOSABLE = new Set<InstallmentSuggestionConflictReason>(['ambiguous_plan_match', 'competing_transactions'])
const REASON_TEXT: Record<string, string> = {
  same_merchant: '거래처 일치', same_amount: '같은 금액', similar_amount: '비슷한 금액',
  same_billing_day: '청구일 일치', near_billing_day: '청구일 인접', same_payment_method: '결제수단 일치',
  same_linked_description: '기존 연결의 원본 설명 일치', confirmed_merchant_alias: '기존 연결로 확인한 거래처 별칭', merchant_alias_rule: '거래처 별칭 규칙 일치',
}
const INACTIVE_TEXT = { deleted: '삭제된', merged: '합쳐진', not_expense: '지출이 아닌 유형으로 고친' } as const

const suggestionKey = (item: InstallmentTransactionSuggestionItem) => `${item.transaction.transaction_id}:${item.installment_plan_id}`

function SuggestionRow({ item, number, onNumberChange }: { item: InstallmentTransactionSuggestionItem; number: string; onNumberChange: (value: string) => void }) {
  const hasWrite = useWriteAccess()
  const link = useLinkTransactionToInstallment()
  const unlinkInactive = useUnlinkInactiveTransactionFromInstallment()
  const exclusion = useReviewInstallmentPlanExclusion()
  const tx = item.transaction
  const excluded = item.review_status === 'not_this_plan'
  const conflict = !excluded && (!item.is_usable || item.conflict_reason != null)
  const blocked = excluded || (conflict && !(item.conflict_reason && CHOOSABLE.has(item.conflict_reason)))
  const stale = item.conflict_reason === 'inactive_installment_link' ? item.conflicting_transaction_id : null
  const busy = !hasWrite || link.isPending || unlinkInactive.isPending || exclusion.isPending
  const parsed = Number(number)
  const valid = Number.isInteger(parsed) && parsed >= 1

  async function connect() {
    if (busy || blocked || !valid) return
    try {
      await link.mutateAsync({ id: tx.transaction_id, data: { installment_plan_id: item.installment_plan_id, installment_number: parsed, memo: null } })
      toast.success(`${item.installment_plan_display_name} ${parsed}회차에 연결했습니다`)
    } catch (error) { toast.error('할부에 연결하지 못했습니다', { description: writeErrorMessage(error) }) }
  }
  async function release(id: number) {
    try {
      await unlinkInactive.mutateAsync(id)
      toast.success('남아 있던 연결을 풀었습니다', { description: '바뀐 목록을 확인한 뒤 연결할 수 있습니다' })
    } catch (error) { toast.error('연결을 풀지 못했습니다', { description: writeErrorMessage(error) }) }
  }
  async function review(action: 'exclude' | 'restore') {
    try {
      await exclusion.mutateAsync({ action, transaction_id: tx.transaction_id, installment_plan_id: item.installment_plan_id })
      toast.success(action === 'exclude' ? `${item.installment_plan_display_name} 할부가 아닌 거래로 넘겼습니다` : '다시 확인할 거래로 돌렸습니다')
    } catch (error) { toast.error('저장하지 못했습니다', { description: writeErrorMessage(error) }) }
  }

  const pair = `${tx.merchant} ${item.installment_plan_display_name}`
  return (
    <LinkRow name={tx.merchant} detail={<Meta parts={[formatDateKo(tx.date), formatWon(Math.abs(tx.amount)), tx.payment_method]} />}
      actions={excluded ? <Button variant="outline" aria-label={`${pair} 되돌리기`} disabled={busy} onClick={() => void review('restore')}>되돌리기</Button> : <>
        <Button variant="outline" aria-label={`${pair} 추천 연결`} disabled={busy || blocked || !valid} onClick={() => void connect()}>연결</Button>
        <Button variant="ghost" aria-label={`${pair} 이 할부 아님`} disabled={busy} onClick={() => void review('exclude')}>이 할부 아님</Button>
      </>}
      footer={conflict ? (
        <Notice className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span>! {item.conflict_reason ? CONFLICT_TEXT[item.conflict_reason] : '지금은 연결할 수 없습니다'}
            {stale != null ? `. ${item.conflicting_transaction_state ? INACTIVE_TEXT[item.conflicting_transaction_state] : '쓰지 않는'} 거래 #${stale}의 연결만 풉니다.` : ''}</span>
          {stale != null ? <Button size="sm" variant="outline" aria-label={`${tx.merchant} 남은 연결 풀기`} disabled={busy} onClick={() => void release(stale)}>남은 연결 풀기</Button> : null}
        </Notice>
      ) : null}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 break-words text-label font-semibold"><Meta parts={[item.installment_plan_display_name, excluded ? '이 할부 아님' : null]} /></p>
        <label className="flex items-center gap-1.5 text-label"><TextInput type="number" min={1} max={item.total_installments} aria-label={`${pair} 회차`} className="w-16" disabled={busy || blocked} value={number} onChange={(event) => onNumberChange(event.target.value)} />/ {item.total_installments}회차</label>
      </div>
      <p className="text-caption text-muted-foreground">{[
        item.amount_delta !== 0 ? `금액 ${formatWon(Math.abs(item.amount_delta))} 차이` : null,
        item.billing_day_delta !== 0 ? `결제일 ${Math.abs(item.billing_day_delta)}일 차이` : null,
        ...item.reason_labels.filter((reason) => reason !== 'similar_amount' || item.amount_delta !== 0).map((reason) => REASON_TEXT[reason] ?? '다른 근거 일치'),
      ].filter(Boolean).join(', ')}</p>
    </LinkRow>
  )
}

function CandidateRow({ item }: { item: InstallmentPlanCandidate }) {
  const hasWrite = useWriteAccess()
  const create = useCreatePlanFromCandidate()
  const review = useReviewInstallmentCandidate()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(item.merchant)
  const [first, setFirst] = useState(item.first_payment_date)
  const [total, setTotal] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const count = Number(total)
  const valid = Boolean(name.trim() && first && Number.isInteger(count) && count >= item.observed_count && count <= 120)
  const disabled = !hasWrite || create.isPending || review.isPending
  const dismissed = item.review_status === 'not_installment'

  async function save() {
    if (!valid || !confirmed) return
    try {
      const result = await create.mutateAsync({ key: item.series_key, data: { display_name: name.trim(), first_payment_date: first, total_installments: count, transaction_ids: item.transaction_ids } })
      toast.success('할부 계획을 만들고 거래를 연결했습니다', { description: `${result.linked_installment_count}건, 총 ${result.total_installments}회` })
    } catch (error) { toast.error('할부 계획을 만들지 못했습니다', { description: writeErrorMessage(error) }) }
  }
  async function setReview(status: 'pending' | 'not_installment') {
    try {
      await review.mutateAsync({ key: item.series_key, status })
      toast.success(status === 'pending' ? '다시 확인할 거래로 돌렸습니다' : '할부가 아닌 거래로 넘겼습니다')
    } catch (error) { toast.error('저장하지 못했습니다', { description: writeErrorMessage(error) }) }
  }

  return (
    <LinkRow name={item.merchant}
      detail={<Meta parts={[`${formatDateKo(item.first_observed_date)} – ${formatDateKo(item.last_observed_date)}`, formatWon(item.monthly_amount), item.payment_method]} />}
      actions={dismissed ? <Button variant="outline" disabled={disabled} onClick={() => void setReview('pending')}>되돌리기</Button> : <>
        <Button variant="outline" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>계획 만들기</Button>
        <Button variant="ghost" disabled={disabled} onClick={() => void setReview('not_installment')}>할부 아님</Button>
        <InstallmentCompletionButton disabled={disabled}
          request={{ action: 'complete', series_key: item.series_key, transaction_ids: item.transaction_ids }}
          subject={`${item.merchant}, ${item.first_observed_date} ~ ${item.last_observed_date}`} />
      </>}
      footer={open && !dismissed ? (
        <div className="mt-4 grid gap-3 border-t border-ui-border pt-4">
          <div className="grid gap-3 sm:grid-cols-3 [&_input]:min-w-0">
            <Field label="계획 이름"><TextInput disabled={disabled} value={name} onChange={(event) => { setName(event.target.value); setConfirmed(false) }} /></Field>
            <Field label="첫 결제일"><TextInput type="date" disabled={disabled} value={first} onChange={(event) => { setFirst(event.target.value); setConfirmed(false) }} /></Field>
            <Field label="총 횟수"><TextInput type="number" min={item.observed_count} max={120} required disabled={disabled} placeholder="총 횟수 입력" value={total} onChange={(event) => { setTotal(event.target.value); setConfirmed(false) }} /></Field>
          </div>
          <label className="flex items-start gap-2 text-caption text-text-secondary"><input type="checkbox" className="mt-0.5" disabled={disabled || !valid} checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>거래 {item.observed_count}건을 이 계획의 회차에 연결하는 것을 확인했습니다.</span></label>
          <Button className="justify-self-end" disabled={disabled || !valid || !confirmed} onClick={() => void save()}>계획 만들고 {item.observed_count}건 연결</Button>
        </div>
      ) : null}>
      <div><p className="text-label font-semibold">{dismissed ? '할부 아님' : '할부 계획 없음'}</p><p className="text-caption text-muted-foreground">{item.observed_count}개월 이어진 결제</p></div>
      {item.starts_at_data_window_edge ? <p className="text-caption text-warn">! 가져온 자료의 첫 달부터 이어진 결제입니다. 앞 회차가 더 있을 수 있으니 첫 결제일을 확인하세요.</p> : null}
    </LinkRow>
  )
}

/** 할부로 보이지만 이어지지 않은 거래. 사람이 누르기 전에는 연결하지도 만들지도 않는다. */
export function InstallmentReviewSection() {
  const hasWrite = useWriteAccess()
  const [includeDismissed, setIncludeDismissed] = useState(false)
  const [page, setPage] = useState(1)
  const [numbers, setNumbers] = useState<Record<string, string>>({})
  const suggestions = useInstallmentTransactionSuggestions({ page, per_page: PAGE_SIZE, include_dismissed: includeDismissed })
  const candidates = useInstallmentPlanCandidates(includeDismissed)
  const accept = useAcceptInstallmentSuggestions()
  const suggested = suggestions.data?.items ?? []
  const planless = candidates.data?.items ?? []
  const clear = suggested.filter((item) => item.confidence === 'high' && item.is_usable && !item.conflict_reason && numbers[suggestionKey(item)] === undefined)
  const loading = suggestions.isLoading || candidates.isLoading

  async function acceptClear() {
    try {
      const result = await accept.mutateAsync({ items: clear.map((item) => ({ transaction_id: item.transaction.transaction_id, installment_plan_id: item.installment_plan_id, installment_number: item.suggested_installment_number })) })
      toast.success(`${result.updated}건을 할부에 연결했습니다`)
    } catch (error) { toast.error('연결하지 못했습니다', { description: writeErrorMessage(error) }) }
  }

  return (
    <Section level={3} title="확인할 거래" help="할부 회차로 보이지만 이어지지 않은 거래입니다. 정기 구독일 수도 있으니 보고 정하세요."
      action={<Toggle label="할부 아님도 보기" checked={includeDismissed} onChange={(checked) => { setIncludeDismissed(checked); setPage(1) }} />}>
      {clear.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-2.5 text-caption text-muted-foreground">
          <span className="flex-1 basis-52">계획과 뚜렷이 맞고 겹치는 회차가 없는 거래 {clear.length}건</span>
          <Button size="sm" variant="outline" disabled={!hasWrite || accept.isPending} onClick={() => void acceptClear()}>{clear.length}건 그대로 연결</Button>
        </div>
      ) : null}
      {suggestions.error ? <ErrorState message={loadErrorMessage(suggestions.error)} onRetry={() => void suggestions.refetch()} /> : null}
      {candidates.error ? <ErrorState message={loadErrorMessage(candidates.error)} onRetry={() => void candidates.refetch()} /> : null}
      {loading ? <RowsSkeleton rows={1} height={63} /> : suggested.length + planless.length > 0 ? (
        <Panel><ul aria-label="확인할 할부 거래">
          {suggested.map((item) => {
            const key = suggestionKey(item)
            return <li key={key} className="border-t border-ui-border first:border-t-0"><SuggestionRow item={item} number={numbers[key] ?? String(item.suggested_installment_number)} onNumberChange={(value) => setNumbers((current) => ({ ...current, [key]: value }))} /></li>
          })}
          {planless.map((item) => <li key={`${item.series_key}:${item.transaction_ids.join(',')}`} className="border-t border-ui-border first:border-t-0"><CandidateRow item={item} /></li>)}
        </ul></Panel>
      ) : !suggestions.error && !candidates.error ? <Panel className="p-5"><EmptyState message="새로 확인할 할부 거래가 없습니다." /></Panel> : null}
      <Pagination page={page} perPage={PAGE_SIZE} total={suggestions.data?.total ?? 0} onPageChange={setPage} />
    </Section>
  )
}
