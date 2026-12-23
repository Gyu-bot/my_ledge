import { useState } from 'react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Field, Select, TextInput, Toggle } from '../../ds/Field'
import { formatNetWon, formatWon } from '../../ds/format'
import { Gap, CellStrip, IconCircle, Panel, Section, type StripCell } from '../../ds/layout'
import { ListSkeleton, Skeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { useLoanSummary, usePatchLoanRepaymentMetadata } from '../../hooks/useAssets'
import { useCommitments, useDataStatus } from '../../hooks/useMetrics'
import { useLoanAccounts, useLoanMerchantRules, useUpdateLoanAccountMetadata } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import type { LoanItem, LoanRepaymentMetadataPatchRequest, LoanRepaymentMethod } from '../../types/asset'
import type { LoanAccountCandidate, LoanKind } from '../../types/transaction'
import { formatDateKo, formatPeriodKo, lastMonths } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { loanIcon } from '../commitments/commitmentText'
import { monthlyPaymentEvidence, monthlyPaymentMissingLabel, monthlyPaymentSourceLabel } from '../networth/loanPresentation'
import { LOAN_KIND_LABEL, REPAYMENT_METHOD_LABEL, accountValue, changedLoanDraft, hasInvalidPaymentEdit, storedLoanDraft, type LoanDraft } from './loanDrafts'

const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3 md:grid-cols-[minmax(170px,1.2fr)_minmax(150px,1.3fr)_128px_auto] md:px-[18px]'

/** 값이 없는 이유를 가른다. 읽는 중이거나 실패한 것을 '없음'이라고 말하지 않는다. */
type ReadState = 'loading' | 'failed' | 'ready'

type MonthRecord = Map<string, { amount: number; count: number }>

function AccountRow({ account, loan, loanState, ruleCount, months, record, recordState }: {
  account: LoanAccountCandidate
  loan: LoanItem | undefined
  loanState: ReadState
  ruleCount: number
  months: string[]
  /** 달마다 연결된 상환 거래. 아직 읽는 중이거나, 읽지 못했거나, 약정에 없는 계좌면 null */
  record: MonthRecord | null
  recordState: ReadState
}) {
  const hasWrite = useWriteAccess()
  const updateMeta = useUpdateLoanAccountMetadata()
  const patchRepayment = usePatchLoanRepaymentMetadata()
  const [open, setOpen] = useState(false)
  const [edits, setEdits] = useState<Partial<LoanDraft>>({})
  const stored = storedLoanDraft(account, loan)
  const changes = changedLoanDraft(stored, edits)
  const draft: LoanDraft = { ...stored, ...changes }
  const invalidPayment = hasInvalidPaymentEdit(stored, changes)
  const saving = updateMeta.isPending || patchRepayment.isPending
  const locked = !hasWrite || saving
  const missing = loan ? monthlyPaymentMissingLabel(loan) : null
  const target = {
    loan_account_id: account.loan_account_id,
    lender: account.loan_account_id === null ? account.lender : null,
    product_name: account.loan_account_id === null ? account.product_name : null,
  }

  function edit(values: Partial<LoanDraft>) {
    setEdits((current) => changedLoanDraft(stored, { ...current, ...values }))
  }

  async function save() {
    if (Object.keys(changes).length === 0 || invalidPayment) return
    const repayment: LoanRepaymentMetadataPatchRequest = {}
    if (changes.monthly_payment_mode === 'automatic') repayment.monthly_payment_mode = 'automatic'
    else if ('monthly_payment' in changes || changes.monthly_payment_mode === 'manual') repayment.monthly_payment = draft.monthly_payment.trim()
    if (changes.repayment_method === 'automatic') repayment.repayment_method_mode = 'automatic'
    else if (changes.repayment_method) repayment.repayment_method = changes.repayment_method
    try {
      if ('display_name_user' in changes || 'loan_kind' in changes) {
        await updateMeta.mutateAsync({
          ...target,
          ...('display_name_user' in changes ? { display_name_user: changes.display_name_user?.trim() || null } : {}),
          ...('loan_kind' in changes ? { loan_kind: changes.loan_kind } : {}),
        })
      }
      if (loan?.id != null && Object.keys(repayment).length > 0) await patchRepayment.mutateAsync({ id: loan.id, data: repayment })
      setEdits({})
      toast.success('대출 계좌 정보를 저장했습니다')
    } catch (error) {
      toast.error('저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function setHidden(hidden: boolean) {
    try {
      await updateMeta.mutateAsync({ ...target, is_hidden: hidden })
      toast.success(hidden ? '대출 계좌를 숨겼습니다' : '대출 계좌를 다시 표시합니다')
    } catch (error) {
      toast.error('대출 계좌 상태를 바꾸지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  const cells = months.map((period): StripCell => {
    const month = record?.get(period)
    return { key: period, tone: month ? 'on' : 'empty', text: `${formatPeriodKo(period)}, ${month ? `${formatNetWon(month.amount)}, ${month.count}건` : '연결된 상환 거래 없음'}` }
  })
  const facts: Array<[string, string]> = [
    ['기관·상품', `${account.lender} ${account.product_name}`],
    ['마지막 자료', account.latest_snapshot_date ? formatDateKo(account.latest_snapshot_date) : '없음'],
    [account.included_in_active_summary ? '잔액' : '마지막 기록 잔액', account.latest_balance ? formatWon(Number(account.latest_balance)) : '없음'],
    ['금리', account.latest_interest_rate ? `${account.latest_interest_rate}%` : '없음'],
    ['만기', account.loan_maturity_date ? formatDateKo(account.loan_maturity_date) : '없음'],
  ]

  return (
    <li className="border-t border-ui-border first:border-t-0">
      <div className={cn(ROW, 'hover:bg-bg-hover')}>
        <div className="flex min-w-0 items-center gap-3">
          <IconCircle icon={loanIcon(`${account.display_name} ${account.product_name}`, account.loan_kind)} />
          <div className="min-w-0">
            <h4 className="break-words text-label font-semibold">{account.display_name}</h4>
            <div className="flex flex-wrap items-center gap-1 text-caption text-muted-foreground">
              {ruleCount ? <span>연결 규칙 {ruleCount}개</span> : null}
              {account.is_hidden ? <Badge variant="neutral">숨김</Badge> : null}
              {!account.included_in_active_summary ? <Badge variant="neutral">현재 합계 제외</Badge> : null}
              {account.is_stale ? <Badge variant="warn">오래된 기록</Badge> : null}
              {account.is_matured ? <Badge variant="neutral">만기 경과</Badge> : null}
            </div>
          </div>
        </div>
        <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-auto">
          {record && months.length ? <CellStrip cells={cells} label={`${account.display_name} 최근 12개월 중 ${cells.filter((cell) => cell.tone === 'on').length}개월 상환 거래 연결됨`} />
            : recordState === 'loading' ? <Skeleton className="h-4" />
              : <span className="text-caption text-muted-foreground">{recordState === 'failed' ? '달별 기록을 읽지 못했습니다' : '약정에 없어 달별 기록을 보이지 않습니다'}</span>}
        </div>
        <div className="text-right">
          {loan?.monthly_payment != null ? <>
            <p className="tnum text-label font-semibold">{formatWon(Number(loan.monthly_payment))}</p>
            <p className={cn('text-caption', missing ? 'text-warn' : 'text-muted-foreground')}>{missing ? '! 근거 부족' : monthlyPaymentSourceLabel(loan)}</p>
          </> : loanState === 'loading' ? <Skeleton className="ml-auto h-4 w-20" />
            : loanState === 'failed' ? <p className="text-caption text-muted-foreground">상환 정보를 읽지 못했습니다</p>
              : <p className={cn('text-caption', loan ? 'text-warn' : 'text-muted-foreground')}>{loan ? '! 월 상환액 없음' : '상환 정보 없음'}</p>}
        </div>
        <Button size="sm" variant="outline" className="col-start-2 row-start-2 justify-self-end md:col-start-auto md:row-start-auto" aria-expanded={open} aria-label={`${account.display_name} 고치기`} onClick={() => setOpen((on) => !on)}>고치기</Button>
      </div>
      {open ? (
        <div className="grid gap-4 border-t border-ui-border bg-bg-side px-4 py-4 md:px-[18px]">
          <dl className="tnum flex flex-wrap gap-x-8 gap-y-2 text-label">
            {facts.map(([label, value]) => <div key={label}><dt className="text-caption text-muted-foreground">{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <div className="grid gap-3 sm:grid-cols-2 [&_input]:min-w-0 [&_select]:min-w-0">
            <Field label="대출 계좌명"><TextInput disabled={locked} placeholder={account.display_name} value={draft.display_name_user} onChange={(event) => edit({ display_name_user: event.target.value })} /></Field>
            <Field label="대출 구분"><Select disabled={locked} value={draft.loan_kind} onChange={(event) => edit({ loan_kind: event.target.value as LoanKind })}>{(Object.entries(LOAN_KIND_LABEL) as [LoanKind, string][]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
            <Field label="월상환액 산정"><Select disabled={locked || loan?.id == null} value={draft.monthly_payment_mode} onChange={(event) => edit({ monthly_payment_mode: event.target.value as 'automatic' | 'manual', ...(event.target.value === 'manual' ? { monthly_payment: draft.monthly_payment } : {}) })}><option value="automatic">자동 추정</option><option value="manual">수동 입력</option></Select></Field>
            <Field label="수동 월상환액" hint={invalidPayment ? '수동 월상환액을 0원 이상 입력하세요' : undefined}><TextInput aria-invalid={invalidPayment || undefined} type="number" min={0} disabled={locked || loan?.id == null || draft.monthly_payment_mode === 'automatic'} value={draft.monthly_payment} onChange={(event) => edit({ monthly_payment: event.target.value, monthly_payment_mode: 'manual' })} /></Field>
            <Field label="상환 방식"><Select disabled={locked || loan?.id == null} value={draft.repayment_method} onChange={(event) => edit({ repayment_method: event.target.value as LoanRepaymentMethod | 'automatic' })}><option value="automatic">자동 (대출 구분 기준)</option>{(Object.entries(REPAYMENT_METHOD_LABEL) as [LoanRepaymentMethod, string][]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
          </div>
          {loan ? (
            <div className="grid gap-0.5 text-caption text-muted-foreground">
              <p className="font-medium text-foreground">월 상환액 근거<Gap />{monthlyPaymentSourceLabel(loan)}</p>
              {missing ? <p className="text-warn">{missing}</p> : null}
              {monthlyPaymentEvidence(loan).map((line) => <p key={line} className="tnum">{line}</p>)}
            </div>
          ) : <p className="text-caption text-muted-foreground">현재 상환 정보가 없어 이름과 구분만 고칠 수 있습니다.</p>}
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="outline" disabled={locked} onClick={() => void setHidden(!account.is_hidden)}>{account.is_hidden ? '다시 표시' : '숨김'}</Button>
            <Button disabled={locked || invalidPayment || Object.keys(changes).length === 0} onClick={() => void save()}>저장</Button>
          </div>
        </div>
      ) : null}
    </li>
  )
}

function readState(query: { data?: unknown; isLoading: boolean; error: unknown }): ReadState {
  return query.data ? 'ready' : query.isLoading ? 'loading' : query.error ? 'failed' : 'ready'
}

export function LoanAccountsSection() {
  const [includeHidden, setIncludeHidden] = useState(false)
  const accounts = useLoanAccounts({ include_hidden: includeHidden })
  const loans = useLoanSummary()
  const rules = useLoanMerchantRules()
  const status = useDataStatus()
  const endPeriod = status.data?.in_progress_period ?? status.data?.as_of.last_closed_period ?? null
  const months = endPeriod ? lastMonths(endPeriod, 12) : []
  const commitments = useCommitments(null)
  const records = new Map<number, MonthRecord>()
  for (const item of commitments.data?.data.items ?? []) {
    if (item.kind !== 'loan' || item.source_id == null || !item.history) continue
    records.set(item.source_id, new Map(item.history.months.filter((month) => month.transaction_count > 0).map((month) => [month.period, { amount: month.amount, count: month.transaction_count }])))
  }
  const items = accounts.data?.items ?? []
  const loanState = readState(loans)
  const recordState = status.isLoading ? 'loading' : status.error ? 'failed' : readState(commitments)

  return (
    <Section level={3} title="대출 계좌" help="칸은 그 달에 연결된 상환 거래가 있었는지 보여 줍니다."
      action={<Toggle label="숨김 포함" checked={includeHidden} onChange={setIncludeHidden} />}>
      {accounts.isLoading ? <ListSkeleton rows={3} /> : accounts.error ? (
        <ErrorState message={loadErrorMessage(accounts.error)} onRetry={() => void accounts.refetch()} />
      ) : items.length === 0 ? <Panel className="p-5"><EmptyState message="등록할 수 있는 대출 계좌가 없습니다." /></Panel> : (
        <Panel>
          <div aria-hidden="true" className={cn(ROW, 'hidden border-b border-ui-border bg-bg-side py-2 text-caption text-muted-foreground md:grid')}>
            <span>대출</span>
            <span className="tnum grid grid-cols-12 gap-[3px] text-center text-micro">{months.map((month) => <span key={month}>{Number(month.slice(5))}</span>)}</span>
            <span className="text-right">월 상환</span><span className="w-[58px]" />
          </div>
          <ul aria-label="대출 계좌">
            {items.map((account) => (
              <AccountRow key={accountValue(account)} account={account} months={months} loanState={loanState} recordState={recordState}
                loan={loans.data?.items.find((loan) => loan.lender === account.lender && loan.product_name === account.product_name)}
                ruleCount={rules.data?.items.filter((rule) => rule.loan_account_id === account.loan_account_id).length ?? 0}
                record={account.loan_account_id == null ? null : records.get(account.loan_account_id) ?? null} />
            ))}
          </ul>
        </Panel>
      )}
    </Section>
  )
}
