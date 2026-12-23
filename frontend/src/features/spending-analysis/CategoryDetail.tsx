import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { NativeSelect } from '../../components/ui/select'
import { useReadContributions, useReadSpendCube } from '../../hooks/useMetrics'
import { useCreateRecurringCommitment } from '../../hooks/useNature'
import { useOneOffEventActions, useOneOffEvents } from '../../hooks/useOneOffEvents'
import { useTransactionList } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { BaselineMethod } from '../../types/metrics'
import type { TransactionResponse } from '../../types/transaction'
import { writeErrorMessage } from '../analysis/text'
import { TransactionRows } from '../transactions/TransactionRows'
import { DataTable, QueryMessage } from './AnalysisPrimitives'
import { categoryLabel, cubeParams, signedWon, won, type AnalysisBasis } from './analysisModel'
import { CategoryDetailTrend } from './CategoryCharts'

const normalizedText = (value: string) => value.trim().replace(/\s+/g, ' ')

const emptyMerchantCell = { charge_total: 0, refund_total: 0, amount: 0 }

type DateRange = { start_date: string; end_date: string }

export function CategoryDetail({ basis, baseline, dates, category, periods, amounts, onClose }: {
  basis: AnalysisBasis
  baseline: BaselineMethod
  dates: DateRange
  category: string
  periods: string[]
  amounts: (number | null)[]
  onClose: () => void
}) {
  const { period, ...scope } = basis
  const [merchant, setMerchant] = useState<string | null>(null)
  const cube = useReadSpendCube({ ...cubeParams(basis), effective_category_major: category, group_by: ['merchant'], limit: 2000 })
  const median = useReadContributions({ period, ...scope, category, baseline: 'median_of_recent_closed_months', lists: 'monthly' })
  const changes = useReadContributions({ period, ...scope, category, baseline, lists: 'monthly', level: 'merchant', limit: 1000 })
  const items = new Map(changes.data?.data.items.map((item) => [item.merchant ?? '', item.change_amount]))
  const merchants = new Map<string, typeof emptyMerchantCell>((cube.data?.data.rows ?? []).map((row) => [row.merchant ?? '', row]))
  if (cube.data && !cube.data.data.truncated) {
    for (const item of changes.data?.data.items ?? []) {
      const name = item.merchant ?? ''
      if (!merchants.has(name) && item.target_amount === 0) {
        merchants.set(name, emptyMerchantCell)
      }
    }
  }

  return <Card aria-label={`${categoryLabel(category)} 상세`}>
    <CardHeader className="flex items-start justify-between gap-2 space-y-0">
      <CardTitle className="break-all" tabIndex={-1} data-category-detail-heading="">{categoryLabel(category)} 상세</CardTitle>
      <Button variant="outline" size="sm" onClick={onClose}>상세 닫기</Button>
    </CardHeader>
    <CardContent className="space-y-4">
      <QueryMessage loading={median.isLoading} error={median.error} retry={() => void median.refetch()} />
      <CategoryDetailTrend periods={periods} amounts={amounts} median={median.data?.data.baseline_total ?? null} />
      <section className="space-y-2 border-t border-ui-border pt-3">
        <div className="flex items-center gap-1"><h3 className="font-semibold">거래처별 결제 · 환불 · 순액</h3><InfoTooltip label="거래처별 결제 · 환불 · 순액" content={`${changes.data?.data.comparison.baseline_method_label ?? '선택한 기준'} 대비 순액 변화입니다. 비교값이 없으면 ‘—’로 표시합니다.`} /></div>
        <QueryMessage loading={cube.isLoading || changes.isLoading} error={cube.error ?? changes.error} retry={() => { void cube.refetch(); void changes.refetch() }} />
        {cube.data?.data.truncated && <p className="text-xs text-warn">금액순 거래처 일부만 표시합니다.</p>}
        {changes.data?.data.items_summary?.truncated && <p className="text-xs text-warn">서버가 반환하지 않은 거래처의 증감은 표시하지 않습니다.</p>}
        {merchants.size > 0 ? <DataTable label="거래처별 결제와 환불" headers={['거래처', '결제', '환불', '순액', '증감']} rows={[...merchants.entries()].map(([name, row]) => {
          const delta = items.get(name)
          return { key: name, cells: [
            <Button size="sm" variant="ghost" className="h-auto min-h-8 w-full justify-start break-all px-0 text-left text-xs text-transfer" onClick={() => setMerchant((current) => current === name ? null : name)} aria-pressed={merchant === name}>{name || '거래처 없음'}</Button>,
            won(row.charge_total), won(row.refund_total), won(row.amount), delta == null ? '—' : signedWon(delta),
          ] }
        })} /> : !cube.isLoading && !cube.error && <p className="text-sm text-muted-foreground">이 범위에 거래처 자료가 없습니다.</p>}
      </section>
      <CategoryTransactions key={JSON.stringify([period, scope, category, merchant, dates])} basis={basis} dates={dates} category={category} merchant={merchant} clearMerchant={() => setMerchant(null)} />
    </CardContent>
  </Card>
}

function CategoryTransactions({ basis, dates, category, merchant, clearMerchant }: { basis: AnalysisBasis; dates: DateRange; category: string; merchant: string | null; clearMerchant: () => void }) {
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<TransactionResponse | null>(null)
  const list = useTransactionList({
    ...dates, type: '지출', category_major: category, ...(merchant !== null ? { merchant } : {}),
    one_off: basis.one_off, spend_scope: basis.spend_scope, sort: 'abs_amount_desc', per_page: 20, page,
  })
  const transactions = list.data?.items ?? []
  const pageCount = list.data ? Math.ceil(list.data.total / list.data.per_page) : 0
  const title = merchant === null ? '카테고리 거래' : `${merchant || '거래처 없음'} 거래`
  return <section className="space-y-2 border-t border-ui-border pt-3">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <div className="flex items-center gap-1"><h3 className="font-semibold">{title}</h3><InfoTooltip label={title} content="절댓값 큰 순으로 원본 거래 금액을 표시합니다. 배분된 환불은 집계 순액과 다를 수 있습니다." /></div>
      {merchant !== null && <Button variant="outline" size="sm" onClick={clearMerchant}>모든 거래처</Button>}
    </div>
    <p className="text-xs text-muted-foreground">{dates.start_date} ~ {dates.end_date}</p>
    <QueryMessage loading={list.isLoading} error={list.error} retry={() => void list.refetch()} />
    {!list.isLoading && !list.error && <TransactionRows caption="선택 범위의 거래" rows={transactions.map((tx) => ({
      id: tx.id, title: tx.merchant,
      sub: tx.memo ?? (normalizedText(tx.merchant) === normalizedText(tx.description) ? '' : tx.description),
      date: tx.date, amount: tx.amount,
    }))} />}
    {pageCount > 1 && <div className="flex flex-wrap items-center gap-2 text-xs">
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</Button>
      <span>{page} / {pageCount}</span>
      <Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>다음</Button>
    </div>}
    {(transactions.length > 0 || selected) && <div className="space-y-2 pt-2">
      <label className="flex flex-wrap items-center gap-2 text-sm font-medium">검토할 거래
        <NativeSelect className="min-w-0 flex-1" value={selected?.id ?? ''} onChange={(event) => setSelected(transactions.find((tx) => tx.id === Number(event.target.value)) ?? null)}>
          <option value="">거래 선택</option>
          {selected && !transactions.some((tx) => tx.id === selected.id) && <option value={selected.id}>{selected.date} {selected.merchant}</option>}
          {transactions.map((tx) => <option key={tx.id} value={tx.id}>{tx.date} {tx.merchant} {signedWon(tx.amount)}</option>)}
        </NativeSelect>
      </label>
      {selected && <TransactionReviewForms key={selected.id} transaction={selected} />}
    </div>}
  </section>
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
    {!hasWrite && <p className="text-xs text-muted-foreground">읽기 전용 · API 키가 필요합니다.</p>}
    {hasWrite && !tx.effective_category_major && <p className="text-xs text-muted-foreground">정기 지급을 등록하려면 먼저 거래의 대분류를 지정하세요.</p>}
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
  return <form className="space-y-2 rounded-md border border-ui-border p-2" onSubmit={(event) => void submit(event)}>
    <label className="block text-sm">일회성 대상 <NativeSelect value={choice} onChange={(event) => setChoice(event.target.value)}>
      <option value="new">새 묶음 만들기</option>
      {(events.data ?? []).map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
    </NativeSelect></label>
    <QueryMessage error={events.error} retry={() => void events.refetch()} />
    {choice === 'new' && <label className="block text-sm">새 묶음 이름<Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} /></label>}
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
  return <form className="space-y-2 rounded-md border border-ui-border p-2" onSubmit={(event) => void submit(event)}>
    <div className="flex items-center gap-1"><h4 className="text-sm font-semibold">정기 지급</h4><InfoTooltip label="정기 지급" content="시작일 이후 거래처와 대·소분류가 모두 같은 거래에 적용합니다." /></div>
    <p className="break-words text-xs text-muted-foreground">{tx.merchant} · {categoryLabel(tx.effective_category_major)}{tx.effective_category_minor ? ` / ${tx.effective_category_minor}` : ''}</p>
    <label className="block text-sm">정기 지급 이름<Input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={100} /></label>
    <label className="block text-sm">시작일<Input type="date" value={start} onChange={(event) => setStart(event.target.value)} required /></label>
    <div className="flex flex-wrap gap-2">
      <label className="text-sm">주기 <NativeSelect value={cycle} onChange={(event) => setCycle(event.target.value as typeof cycle)}><option value="">미정</option><option value="monthly">매월</option><option value="yearly">매년</option></NativeSelect></label>
      <label className="text-sm">조정 가능성 <NativeSelect value={adjustability} onChange={(event) => setAdjustability(event.target.value as typeof adjustability)}><option value="">미정</option><option value="adjustable">조정 가능</option><option value="protected">보호</option></NativeSelect></label>
    </div>
    <Button size="sm" type="submit" disabled={create.isPending || !start}>정기 지급 저장</Button>
  </form>
}
