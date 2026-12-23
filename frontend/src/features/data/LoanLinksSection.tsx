import { useState } from 'react'
import { ListChecks } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { BulkBar } from '../../ds/BulkBar'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Select, TextInput } from '../../ds/Field'
import { formatSignedWon } from '../../ds/format'
import { Gap, Chips, Panel, Section } from '../../ds/layout'
import { Pagination } from '../../ds/Pagination'
import { RowsSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { useAcceptLoanSuggestions, useBulkLinkTransactionsToLoan, useLoanAccounts, useLoanTransactionMappings } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { LoanLinkStateFilter, LoanRepaymentType, LoanTransactionMappingItem } from '../../types/transaction'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { LoanCandidateRow } from '../workbench/LoanCandidateRow'
import { LoanRulePrompt, type LoanRuleTarget } from '../workbench/LoanRulePrompt'
import { REPAYMENT_LABEL, REPAYMENT_TYPES, accountIdFromValue, accountValue } from './loanDrafts'

const PAGE_SIZE = 10
const LINK_STATES = ['unlinked', 'linked', 'all'] as const satisfies readonly LoanLinkStateFilter[]
const LINK_STATE_TEXT: Record<LoanLinkStateFilter, string> = { unlinked: '연결 안 됨', linked: '연결됨', all: '모두' }
interface Filter { search: string; linked: LoanLinkStateFilter; account: string; repayment: '' | LoanRepaymentType }

function LinkedRow({ item }: { item: LoanTransactionMappingItem }) {
  if (!item.link) return null
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 md:px-[18px]">
      <div className="min-w-0 flex-1 basis-48">
        <h4 className="break-words text-label font-semibold">{item.merchant}</h4>
        <p className="tnum text-caption text-muted-foreground">{formatDateKo(item.date)}</p>
      </div>
      <p className="text-label">{item.link.display_name}<Gap /><span className="text-muted-foreground">{REPAYMENT_LABEL[item.link.repayment_type]}</span></p>
      <span className="tnum whitespace-nowrap text-label font-semibold">{formatSignedWon(item.amount)}</span>
    </div>
  )
}

/** 상환으로 보이는 거래를 사람이 대출 계좌에 연결한다. 누르기 전에는 아무것도 연결하지 않는다. */
export function LoanLinksSection() {
  const hasWrite = useWriteAccess()
  const accounts = useLoanAccounts({ include_hidden: true })
  const [params, setParams] = useSearchParams()
  const filter: Filter = {
    search: params.get('q') ?? '',
    linked: LINK_STATES.find((value) => value === params.get('linked')) ?? 'unlinked',
    account: params.get('account') ?? '',
    repayment: REPAYMENT_TYPES.find(([value]) => value === params.get('repayment'))?.[0] ?? '',
  }
  const page = Math.max(1, Number(params.get('page')) || 1)
  const [search, setSearch] = useState(filter.search)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [linkAccount, setLinkAccount] = useState('')
  const [linkRepayment, setLinkRepayment] = useState<LoanRepaymentType>('mixed')
  const [ruleTargets, setRuleTargets] = useState<LoanRuleTarget[]>([])
  const link = useBulkLinkTransactionsToLoan()
  const accept = useAcceptLoanSuggestions()
  const mappings = useLoanTransactionMappings({
    page, per_page: PAGE_SIZE,
    search: filter.search || undefined,
    linked: filter.linked,
    loan_account_id: accountIdFromValue(filter.account),
    repayment_type: filter.repayment || undefined,
  })
  const items = mappings.data?.items ?? []
  const total = mappings.data?.total ?? 0
  const accountItems = accounts.data?.items ?? []
  const eligible = items.filter((item) => !item.link && item.suggested_loan_account_id && !item.suggestion_ambiguous && item.suggestion_confidence === 'high' && (selected.size === 0 || selected.has(item.transaction_id)))
  const allSelected = items.length > 0 && items.every((item) => selected.has(item.transaction_id))

  function write(values: Record<string, string>) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      for (const [key, value] of Object.entries(values)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      return next
    }, { replace: true })
  }

  function narrow(values: Partial<Filter>) {
    const next = { ...filter, ...values }
    write({ q: next.search, linked: next.linked === 'unlinked' ? '' : next.linked, account: next.account, repayment: next.repayment, page: '' })
    setSelected(new Set())
  }

  function toggle(id: number) {
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  async function connect() {
    const account = accountItems.find((candidate) => accountValue(candidate) === linkAccount)
    if (!account || selected.size === 0) return
    try {
      const result = await link.mutateAsync({
        transaction_ids: [...selected],
        loan_account_id: account.loan_account_id,
        lender: account.loan_account_id === null ? account.lender : null,
        product_name: account.loan_account_id === null ? account.product_name : null,
        repayment_type: linkRepayment,
        memo: null,
      })
      const accountId = account.loan_account_id
      if (accountId !== null) setRuleTargets(items.filter((item) => selected.has(item.transaction_id)).map((item) => ({ merchant: item.merchant, accountId, repayment: linkRepayment })))
      toast.success(`${result.updated}건을 대출에 연결했습니다`)
      setSelected(new Set())
      setLinkAccount('')
    } catch (error) {
      toast.error('대출에 연결하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function acceptSuggested() {
    const pairs = eligible.flatMap((item) => item.suggested_loan_account_id ? [{ item, accountId: item.suggested_loan_account_id }] : [])
    if (!pairs.length) return
    try {
      const result = await accept.mutateAsync({ items: pairs.map(({ item, accountId }) => ({ transaction_id: item.transaction_id, loan_account_id: accountId })) })
      setRuleTargets(pairs.map(({ item, accountId }) => ({ merchant: item.merchant, accountId, repayment: 'unknown' })))
      setSelected(new Set())
      toast.success(`${result.updated}건을 이전 연결과 같은 대출에 연결했습니다`)
    } catch (error) { toast.error('연결하지 못했습니다', { description: writeErrorMessage(error) }) }
  }

  return (
    <Section level={3} title="연결할 거래" help="상환으로 보이는 거래입니다. 누르기 전에는 아무것도 연결하지 않습니다."
      action={<Button variant="outline" aria-pressed={selecting} disabled={!hasWrite || !items.length} onClick={() => { setSelecting(!selecting); setSelected(new Set()) }}><ListChecks aria-hidden="true" className="size-4" />{selecting ? '고르기 끝내기' : '골라서 연결'}</Button>}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Chips label="연결 상태" value={filter.linked} onChange={(linked) => narrow({ linked })}
          options={LINK_STATES.map((value) => ({ value, label: LINK_STATE_TEXT[value], count: value === filter.linked ? mappings.data?.total : undefined }))} />
        <div className="flex flex-wrap items-center gap-1.5">
          <Select value={filter.account} onChange={(event) => narrow({ account: event.target.value })} aria-label="대출 계좌로 거르기" className="max-w-40"><option value="">모든 대출 계좌</option>{accountItems.map((account) => <option key={accountValue(account)} value={accountValue(account)}>{account.display_name}</option>)}</Select>
          <Select value={filter.repayment} onChange={(event) => narrow({ repayment: event.target.value as '' | LoanRepaymentType })} aria-label="상환 구분으로 거르기"><option value="">모든 상환 구분</option>{REPAYMENT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
          <form onSubmit={(event) => { event.preventDefault(); narrow({ search: search.trim() }) }}>
            <TextInput type="search" aria-label="상환 거래 찾기" placeholder="거래처·설명 검색" className="w-40" value={search} onChange={(event) => { setSearch(event.target.value); if (!event.target.value) narrow({ search: '' }) }} />
          </form>
        </div>
      </div>
      {eligible.length > 0 || selecting ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-2.5 text-caption text-muted-foreground">
          {selecting ? <label className="flex items-center gap-2"><Checkbox checked={allSelected} onCheckedChange={() => setSelected(allSelected ? new Set() : new Set(items.map((item) => item.transaction_id)))} />이 쪽 모두 고르기</label> : null}
          <span className="flex-1 basis-52">{selected.size ? '고른 거래' : '이 쪽'}에서 이전 연결이나 규칙과 뚜렷이 맞는 거래 {eligible.length}건</span>
          <Button size="sm" variant="outline" disabled={!hasWrite || !eligible.length || accept.isPending || link.isPending} onClick={() => void acceptSuggested()}>{eligible.length}건 그대로 연결</Button>
        </div>
      ) : null}
      {ruleTargets.length > 0 ? <LoanRulePrompt targets={ruleTargets} onClose={() => setRuleTargets([])} /> : null}
      {mappings.isLoading ? <RowsSkeleton rows={PAGE_SIZE} height={63} /> : mappings.error ? (
        <ErrorState message={loadErrorMessage(mappings.error)} onRetry={() => void mappings.refetch()} />
      ) : items.length === 0 ? <Panel className="p-5"><EmptyState message={filter.linked === 'unlinked' && !filter.search && !filter.account && !filter.repayment ? '연결을 기다리는 상환 거래가 없습니다.' : '조건에 맞는 상환 거래가 없습니다.'} /></Panel> : (
        <Panel><ul aria-label="상환 거래">
          {items.map((item) => (
            <li key={item.transaction_id} className="flex min-w-0 items-center border-t border-ui-border first:border-t-0 hover:bg-bg-hover [&>div]:min-w-0 [&>div]:flex-1">
              {selecting ? <Checkbox className="ml-4" aria-label={`${item.merchant} ${item.date} 선택`} checked={selected.has(item.transaction_id)} onCheckedChange={() => toggle(item.transaction_id)} /> : null}
              {item.link ? <LinkedRow item={item} /> : <LoanCandidateRow item={item} accounts={accountItems} onLinked={setRuleTargets} />}
            </li>
          ))}
        </ul></Panel>
      )}
      <Pagination page={page} perPage={PAGE_SIZE} total={total} onPageChange={(next) => { write({ page: next === 1 ? '' : String(next) }); setSelected(new Set()) }} />
      <BulkBar count={selected.size} onClear={() => { setSelected(new Set()); setLinkAccount('') }}>
        <Select aria-label="연결 대출 계좌" value={linkAccount} onChange={(event) => setLinkAccount(event.target.value)}><option value="">계좌 고르기</option>{accountItems.map((account) => <option key={accountValue(account)} value={accountValue(account)}>{account.display_name}</option>)}</Select>
        <Select aria-label="한꺼번에 정할 상환 구분" value={linkRepayment} onChange={(event) => setLinkRepayment(event.target.value as LoanRepaymentType)}>{REPAYMENT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
        <Button disabled={!hasWrite || !linkAccount || link.isPending} onClick={() => void connect()}>대출 연결</Button>
      </BulkBar>
    </Section>
  )
}
