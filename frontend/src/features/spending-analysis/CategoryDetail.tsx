import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { NativeSelect } from '../../components/ui/select'
import { useReadContributions, useReadSpendCube } from '../../hooks/useMetrics'
import { useCreateRecurringCommitment } from '../../hooks/useNature'
import { useOneOffEventActions, useOneOffEvents } from '../../hooks/useOneOffEvents'
import { useTransactionList } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { BaselineMethod } from '../../types/metrics'
import type { TransactionResponse } from '../../types/transaction'
import { formatDateKo } from '../analysis/periods'
import { writeErrorMessage } from '../analysis/text'
import { TransactionRows } from '../transactions/TransactionRows'
import { cn } from '../../lib/utils'
import { QueryMessage } from './AnalysisPrimitives'
import { DeltaText } from './CategoryRows'
import { baselineName, categoryLabel, comparisonParams, cubeParams, signedWon, won, type AnalysisBasis } from './analysisModel'
import { Gap } from '../../ds/layout'

const normalizedText = (value: string) => value.trim().replace(/\s+/g, ' ')

const PER_PAGE = 8
const MERCHANTS_SHOWN = 6
const emptyMerchantCell = { charge_total: 0, refund_total: 0, amount: 0 }

type DateRange = { start_date: string; end_date: string }

/** 카테고리 행 아래에 펼쳐지는 거래처와 거래. */
export function CategoryDetail({ basis, baseline, dates, category, color }: {
  basis: AnalysisBasis
  baseline: BaselineMethod
  dates: DateRange
  category: string
  color: string
}) {
  const { period, ...scope } = basis
  const [merchant, setMerchant] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const cube = useReadSpendCube({ ...cubeParams(basis), effective_category_major: category, group_by: ['merchant'], limit: 2000 })
  const changes = useReadContributions({ period, ...scope, category, ...comparisonParams(baseline), lists: 'monthly', level: 'merchant', limit: 1000 })
  const items = new Map(changes.data?.data.items.map((item) => [item.merchant_key ?? '', item]))
  const merchants = new Map<string, typeof emptyMerchantCell>((cube.data?.data.rows ?? []).map((row) => [row.merchant ?? '', row]))
  if (cube.data && !cube.data.data.truncated) {
    for (const item of changes.data?.data.items ?? []) {
      const name = item.merchant_key ?? ''
      if (!merchants.has(name) && item.target_amount === 0) merchants.set(name, emptyMerchantCell)
    }
  }
  const list = [...merchants.entries()].sort((a, b) => b[1].amount - a[1].amount)
  const shown = all ? list : list.slice(0, MERCHANTS_SHOWN)
  const max = Math.max(1, ...list.map(([, row]) => row.amount))
  const base = baselineName(baseline, changes.data?.data.comparison.partial_month_handling)

  return <section aria-label={`${categoryLabel(category)} 상세`} className="grid gap-5 border-t border-ui-border bg-muted/40 px-4 py-4 lg:grid-cols-2 [&>*]:min-w-0">
    <div className="grid content-start gap-3">
      <div className="flex items-center gap-1"><h3 className="text-label font-semibold">거래처</h3><InfoTooltip label="거래처" content={`결제에서 환불을 뺀 금액입니다. ${base}과 견줄 값이 없으면 ‘—’로 표시합니다.`} /></div>
      <QueryMessage loading={cube.isLoading || changes.isLoading} error={cube.error ?? changes.error} retry={() => { void cube.refetch(); void changes.refetch() }} />
      {cube.data?.data.truncated && <p className="text-caption text-warn">금액이 큰 거래처 일부만 표시합니다.</p>}
      {changes.data?.data.items_summary?.truncated && <p className="text-caption text-warn">서버가 돌려주지 않은 거래처의 차이는 표시하지 않습니다.</p>}
      {list.length > 0 ? <ul aria-label="거래처별 금액" className="grid gap-1">{shown.map(([name, row]) => {
        const item = items.get(name)
        const on = merchant === name
        return <li key={name}>
          <button type="button" aria-pressed={on} aria-label={name || '거래처 없음'} onClick={() => setMerchant(on ? null : name)}
            className={cn('grid w-full gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', on && 'bg-accent-bg hover:bg-accent-bg')}>
            <span className="flex items-baseline justify-between gap-3 text-label"><span className="min-w-0 break-words">{name || '거래처 없음'}</span><span className="tnum shrink-0 font-semibold">{won(row.amount)}</span></span>
            <span aria-hidden="true" className="h-2 overflow-hidden bg-muted"><i className="block h-full" style={{ width: `${Math.max(row.amount, 0) / max * 100}%`, background: color }} /></span>
            <span className="tnum flex flex-wrap justify-between gap-x-3 text-caption text-muted-foreground">
              <span>{base} {item?.baseline_amount == null ? '—' : won(item.baseline_amount)}{row.refund_total !== 0 && `, 결제 ${won(row.charge_total)}, 환불 ${won(row.refund_total)}`}</span>
              <DeltaText amount={item?.change_amount} />
            </span>
          </button>
        </li>
      })}</ul> : !cube.isLoading && !cube.error && <p className="text-label text-muted-foreground">이 범위에 거래처 자료가 없습니다.</p>}
      {list.length > MERCHANTS_SHOWN && <Button size="sm" variant="outline" className="justify-self-start" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '큰 거래처만 보기' : `나머지 ${list.length - MERCHANTS_SHOWN}곳 보기`}</Button>}
    </div>
    <CategoryTransactions key={JSON.stringify([period, scope, category, merchant, dates])} basis={basis} dates={dates} category={category} merchant={merchant} clearMerchant={() => setMerchant(null)} />
  </section>
}

function CategoryTransactions({ basis, dates, category, merchant, clearMerchant }: { basis: AnalysisBasis; dates: DateRange; category: string; merchant: string | null; clearMerchant: () => void }) {
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<TransactionResponse | null>(null)
  const list = useTransactionList({
    ...dates, type: '지출', category_major: category, ...(merchant !== null ? { merchant } : {}),
    one_off: basis.one_off, spend_scope: basis.spend_scope, sort: 'abs_amount_desc', per_page: PER_PAGE, page,
  })
  const transactions = list.data?.items ?? []
  const pageCount = list.data ? Math.ceil(list.data.total / list.data.per_page) : 0
  const title = merchant === null ? '큰 거래' : `${merchant || '거래처 없음'} 거래`
  return <div className="grid content-start gap-3">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <div className="flex items-center gap-1"><h3 className="text-label font-semibold">{title}</h3><InfoTooltip label={title} content="절댓값 큰 순으로 원본 거래 금액을 표시합니다. 배분된 환불은 집계 순액과 다를 수 있습니다." /></div>
      {merchant !== null && <Button variant="outline" size="sm" onClick={clearMerchant}>모든 거래처</Button>}
    </div>
    <p className="tnum -mt-2 text-caption text-muted-foreground">{formatDateKo(dates.start_date)}부터 {formatDateKo(dates.end_date)}까지 {list.data ? `${list.data.total.toLocaleString('ko-KR')}건` : ''}</p>
    <QueryMessage loading={list.isLoading} error={list.error} retry={() => void list.refetch()} />
    {!list.isLoading && !list.error && <TransactionRows caption="선택 범위의 거래" rows={transactions.map((tx) => ({
      id: tx.id, title: tx.merchant,
      sub: tx.memo ?? (normalizedText(tx.merchant) === normalizedText(tx.description) ? '' : tx.description),
      date: tx.date, amount: tx.amount,
    }))} />}
    {pageCount > 1 && <div className="flex flex-wrap items-center gap-2 text-caption">
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</Button>
      <span>{page} / {pageCount}</span>
      <Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>다음</Button>
    </div>}
    {(transactions.length > 0 || selected) && <details className="text-label">
      <summary className="cursor-pointer font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">거래를 일회성·할부·정기 지급에 넣기</summary>
      <div className="mt-2 grid gap-2">
      <label className="flex flex-wrap items-center gap-2 text-label">넣을 거래
        <NativeSelect className="min-w-0 flex-1" value={selected?.id ?? ''} onChange={(event) => setSelected(transactions.find((tx) => tx.id === Number(event.target.value)) ?? null)}>
          <option value="">거래 선택</option>
          {selected && !transactions.some((tx) => tx.id === selected.id) && <option value={selected.id}>{selected.date} {selected.merchant}</option>}
          {transactions.map((tx) => <option key={tx.id} value={tx.id}>{tx.date} {tx.merchant} {signedWon(tx.amount)}</option>)}
        </NativeSelect>
      </label>
      {selected && <TransactionReviewForms key={selected.id} transaction={selected} />}
      </div>
    </details>}
  </div>
}

function TransactionReviewForms({ transaction }: { transaction: TransactionResponse }) {
  const hasWrite = useWriteAccess()
  const [mode, setMode] = useState<'one-off' | 'recurring' | null>(null)
  const tx = transaction
  const installmentQuery = new URLSearchParams({ tab: 'links', search: tx.merchant })
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" aria-expanded={mode === 'one-off'} disabled={!hasWrite} onClick={() => setMode(mode === 'one-off' ? null : 'one-off')}>일회성 묶기</Button>
      <Button size="sm" variant="outline" asChild><Link to={`/cleanup/installments?${installmentQuery}`}>할부 연결</Link></Button>
      <Button size="sm" variant="outline" aria-expanded={mode === 'recurring'} disabled={!hasWrite || !tx.effective_category_major || !tx.merchant} onClick={() => setMode(mode === 'recurring' ? null : 'recurring')}>정기 등록</Button>
    </div>
    {!hasWrite && <p className="text-caption text-muted-foreground">읽기만 할 수 있습니다. 바꾸려면 쓰기 권한이 필요합니다.</p>}
    {hasWrite && !tx.effective_category_major && <p className="text-caption text-muted-foreground">정기 지급을 등록하려면 먼저 거래의 대분류를 지정하세요.</p>}
    {mode === 'one-off' && <OneOffForm id={tx.id} onDone={() => setMode(null)} />}
    {mode === 'recurring' && <RecurringForm tx={tx} onDone={() => setMode(null)} />}
  </div>
}

function OneOffForm({ id, onDone }: { id: number; onDone: () => void }) {
  const events = useOneOffEvents()
  const { create, editMembers } = useOneOffEventActions()
  const [choice, setChoice] = useState('new')
  const [name, setName] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      if (choice === 'new') await create.mutateAsync({ name: name.trim(), transaction_ids: [id] })
      else await editMembers.mutateAsync({ eventId: Number(choice), method: 'POST', transactionIds: [id] })
      toast.success('일회성 묶음에 거래를 넣었습니다')
      onDone()
    } catch (error) {
      toast.error('일회성 묶기 실패', { description: writeErrorMessage(error) })
    }
  }
  return <form className="space-y-2 rounded-md border border-ui-border bg-card p-3" onSubmit={(event) => void submit(event)}>
    <label className="block text-label">일회성 대상 <NativeSelect value={choice} onChange={(event) => setChoice(event.target.value)}>
      <option value="new">새 묶음 만들기</option>
      {(events.data ?? []).map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
    </NativeSelect></label>
    <QueryMessage error={events.error} retry={() => void events.refetch()} />
    {choice === 'new' && <label className="block text-label">새 묶음 이름<Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} /></label>}
    <Button size="sm" type="submit" disabled={create.isPending || editMembers.isPending || (choice === 'new' && !name.trim())}>일회성 묶음 저장</Button>
  </form>
}

function RecurringForm({ tx, onDone }: { tx: TransactionResponse; onDone: () => void }) {
  const create = useCreateRecurringCommitment()
  const [label, setLabel] = useState(tx.merchant)
  const [start, setStart] = useState(tx.date)
  const [cycle, setCycle] = useState<'monthly' | 'yearly' | ''>('')
  const [adjustability, setAdjustability] = useState<'protected' | 'adjustable' | ''>('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      await create.mutateAsync({
        label: label.trim() || null, match_scope: 'merchant', merchant_match: 'exact', merchant: tx.merchant,
        category_major: tx.effective_category_major, category_minor: tx.effective_category_minor,
        start_date: start || null, end_date: null, cycle: cycle || null, adjustability: adjustability || null,
        total_count: null, amount_kind: null, memo: null,
      })
      toast.success('정기 지급을 등록했습니다')
      onDone()
    } catch (error) {
      toast.error('정기 등록 실패', { description: writeErrorMessage(error) })
    }
  }
  return <form className="space-y-2 rounded-md border border-ui-border bg-card p-3" onSubmit={(event) => void submit(event)}>
    <div className="flex items-center gap-1"><h4 className="text-sm font-semibold">정기 지급</h4><InfoTooltip label="정기 지급" content="시작일 이후 거래처와 대·소분류가 모두 같은 거래에 적용합니다." /></div>
    <p className="break-words text-caption text-muted-foreground">{tx.merchant}<Gap />{categoryLabel(tx.effective_category_major)}{tx.effective_category_minor ? ` / ${tx.effective_category_minor}` : ''}</p>
    <label className="block text-label">정기 지급 이름<Input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={100} /></label>
    <label className="block text-label">시작일<Input type="date" value={start} onChange={(event) => setStart(event.target.value)} required /></label>
    <div className="flex flex-wrap gap-2">
      <label className="text-sm">주기 <NativeSelect value={cycle} onChange={(event) => setCycle(event.target.value as typeof cycle)}><option value="">미정</option><option value="monthly">매월</option><option value="yearly">매년</option></NativeSelect></label>
      <label className="text-sm">조정 가능성 <NativeSelect value={adjustability} onChange={(event) => setAdjustability(event.target.value as typeof adjustability)}><option value="">미정</option><option value="adjustable">조정 가능</option><option value="protected">보호</option></NativeSelect></label>
    </div>
    <Button size="sm" type="submit" disabled={create.isPending || !start}>정기 지급 저장</Button>
  </form>
}
