import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronDown, Repeat } from 'lucide-react'
import { transactionApi } from '../../api/transactions'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { categoryIcon } from '../../ds/categoryIcon'
import { MonthBars } from '../../ds/charts/MonthBars'
import { Gap, Figures, IconCircle, PageBody, Panel, Section } from '../../ds/layout'
import { rowClick } from '../../ds/rowClick'
import { Pagination } from '../../ds/Pagination'
import { Pick } from '../../ds/Pick'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import { useDataStatus, useSpendCube } from '../../hooks/useMetrics'
import {
  useBulkSetAdjustability,
  useDeleteCategoryDefault,
  useSetCategoryDefault,
} from '../../hooks/useNature'
import { useTransactionList } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import type { SpendCubeQuery, SpendCubeRow } from '../../types/metrics'
import type { AdjustabilityValue } from '../../types/nature'
import type { TransactionListParams } from '../../types/transaction'
import { lastMonths, periodDateRange } from '../analysis/periods'
import { loadErrorMessage, sharePct, writeErrorMessage } from '../analysis/text'
import { ADJUSTABILITY_HELP, ADJUSTABILITY_TEXT, categoryText } from '../classification/labels'
import { TransactionEditor } from '../transactions/TransactionEditor'
import { useTransactionSheet } from '../transactions/transactionSheetContext'
import { BulkRejections } from '../transactions/BulkRejections'
import { BULK_TRANSACTION_LIMIT, parseBulkRejections } from '../transactions/bulkEditRejections'

const QUEUE_PAGE_SIZE = 25
const CUBE_LIMIT = 2000
const PREVIEW_LIMIT = 50

type QueueView = 'merchant' | 'category'
type QueueRange = 'all' | 'recent12'

interface DateScope {
  start_period?: string
  end_period?: string
  start_date?: string
  end_date?: string
}

const VALUES: AdjustabilityValue[] = ['protected', 'adjustable']

function groupKey(row: SpendCubeRow): string {
  return `${row.effective_category_major ?? ''}\u0000${row.effective_category_minor ?? ''}\u0000${row.merchant ?? ''}`
}

interface Group {
  category: string
  /** 거래처 묶음일 때만: 소분류까지 같아야 같은 묶음이다(null = 소분류 없음) */
  minor: string | null | undefined
  merchant: string | null
}

function groupOf(row: SpendCubeRow, view: QueueView): Group {
  return view === 'merchant'
    ? { category: row.effective_category_major ?? '', minor: row.effective_category_minor, merchant: row.merchant }
    : { category: row.effective_category_major ?? '', minor: undefined, merchant: null }
}

function inGroup(tx: { effective_category_major: string; effective_category_minor: string | null; merchant: string }, group: Group): boolean {
  return (
    tx.effective_category_major === group.category &&
    (group.minor === undefined || tx.effective_category_minor === group.minor) &&
    (group.merchant === null || tx.merchant === group.merchant)
  )
}

function groupParams(group: Group, scope: DateScope): TransactionListParams {
  return {
    type: '지출',
    adjustability: 'undecided',
    category_major: group.category,
    ...(group.merchant !== null ? { merchant: group.merchant } : {}),
    ...(group.minor !== undefined ? { category_minor: group.minor ?? '' } : {}),
    ...(scope.start_date ? { start_date: scope.start_date } : {}),
    ...(scope.end_date ? { end_date: scope.end_date } : {}),
  }
}

type TransactionLabels = Map<number, string>

/** Gather one atomic request. Never split a batch or silently truncate it. */
async function undecidedTransactions(group: Group, scope: DateScope): Promise<TransactionLabels> {
  const base = { ...groupParams(group, scope), per_page: BULK_TRANSACTION_LIMIT }
  const ids: TransactionLabels = new Map()
  for (let page = 1; page < 500; page += 1) {
    const result = await transactionApi.list({ ...base, page })
    for (const tx of result.items) {
      if (inGroup(tx, group)) ids.set(tx.id, `${tx.date} ${tx.merchant}`)
    }
    if (ids.size > BULK_TRANSACTION_LIMIT || page * result.per_page >= result.total) return ids
  }
  throw new Error('거래를 모두 확인할 수 없습니다.')
}

function GroupTransactions({ group, scope }: { group: Group; scope: DateScope }) {
  const hasWrite = useWriteAccess()
  const bulk = useBulkSetAdjustability()
  const sheet = useTransactionSheet()
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [failure, setFailure] = useState<unknown>(null)
  const { category, merchant } = group
  const list = useTransactionList({ ...groupParams(group, scope), per_page: PREVIEW_LIMIT })
  if (list.isLoading) return <ListSkeleton rows={3} />
  if (list.error) return <ErrorState message={loadErrorMessage(list.error)} onRetry={() => void list.refetch()} />
  const items = (list.data?.items ?? []).filter((tx) => inGroup(tx, group))
  const activeSelection = items.filter((tx) => selected.has(tx.id))
  const labels = new Map(items.map((tx) => [tx.id, `${tx.date} ${tx.merchant}`]))

  async function saveSelection(value: AdjustabilityValue) {
    if (!hasWrite || bulk.isPending || activeSelection.length === 0) return
    setFailure(null)
    try {
      const result = await bulk.mutateAsync({ transaction_ids: activeSelection.map((tx) => tx.id), adjustability: value })
      setSelected(new Set())
      toast.success(`선택한 거래 중 ${result.changed_count}건을 '${ADJUSTABILITY_TEXT[value]}'(으)로 저장했습니다`)
    } catch (error) {
      setFailure(error)
    }
  }

  return (
    <div className="space-y-2">
      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-caption">
          <span role="status" className="text-muted-foreground">{activeSelection.length}건 선택</span>
          {VALUES.map((value) => (
            <Button key={value} size="sm" variant="outline" disabled={!hasWrite || bulk.isPending || !activeSelection.length}
              onClick={() => void saveSelection(value)}>선택 거래 {ADJUSTABILITY_TEXT[value]} 저장</Button>
          ))}
        </div>
      )}
      <BulkRejections error={failure} transactionLabels={labels} />
      {items.length === 0 ? <p className="text-caption text-text-muted">미정인 거래가 남아 있지 않습니다.</p> : (
        <ul aria-label={`${merchant ?? category} 미정 거래`} className="divide-y divide-ui-border rounded-md border border-ui-border bg-card">
          {items.map((tx) => (
            <li key={tx.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-2">
              <Checkbox aria-label={`${tx.merchant} ${tx.date} 거래 #${tx.id} 선택`} checked={selected.has(tx.id)}
                disabled={!hasWrite || bulk.isPending}
                onCheckedChange={(checked) => {
                  setFailure(null)
                  setSelected((current) => {
                    const next = new Set(current)
                    if (checked === true) next.add(tx.id)
                    else next.delete(tx.id)
                    return next
                  })
                }}
              />
              <span className="tnum w-[5.5rem] shrink-0 text-micro text-text-muted">{tx.date}</span>
              <span className="min-w-0 flex-1 basis-32">
                <span className="block truncate text-label text-text-primary">{tx.merchant}</span>
                <span className="block truncate text-micro text-text-muted">{[tx.effective_category_major, tx.effective_category_minor, tx.memo].filter(Boolean).join(', ')}</span>
              </span>
              <span className="tnum shrink-0 text-label font-semibold text-text-primary">{formatSignedWon(tx.amount)}</span>
              <Button size="sm" variant="ghost" onClick={(event) => sheet.open({ id: tx.id, trigger: event.currentTarget })} aria-label={`${tx.merchant} ${tx.date} 거래 ${hasWrite ? '고치기' : '상세'}`}>{hasWrite ? '고치기' : '상세'}</Button>
            </li>
          ))}
        </ul>
      )}
      {(list.data?.total ?? 0) > PREVIEW_LIMIT ? (
        <div className="flex flex-wrap items-center gap-1 text-caption text-text-muted">
          <span>최근 {PREVIEW_LIMIT}건 표시<Gap />한 번에 최대 {BULK_TRANSACTION_LIMIT}건 저장</span>
          <InfoTooltip label="미정 거래 미리보기" content="더 많은 거래는 기간을 좁히거나 거래 원장에서 선택하세요." />
        </div>
      ) : null}
      {sheet.fallback && <TransactionEditor transactionId={sheet.fallback.id} trigger={sheet.fallback.trigger} onClose={sheet.clearFallback} />}
    </div>
  )
}

interface QueueRowProps {
  row: SpendCubeRow
  view: QueueView
  undecidedTotal: number
  /** 막대 길이의 기준이 되는 가장 큰 묶음 금액 */
  largest: number
  scope: DateScope
}

function QueueRow({ row, view, undecidedTotal, largest, scope }: QueueRowProps) {
  const hasWrite = useWriteAccess()
  const setDefault = useSetCategoryDefault()
  const deleteDefault = useDeleteCategoryDefault()
  const bulk = useBulkSetAdjustability()
  const [open, setOpen] = useState(false)
  const [locating, setLocating] = useState(false)
  const [tooMany, setTooMany] = useState(false)
  const [failure, setFailure] = useState<{ error: unknown; labels: TransactionLabels } | null>(null)
  const group = groupOf(row, view)
  const { category, merchant } = group
  const busy = setDefault.isPending || bulk.isPending || locating
  const title = merchant ?? (category || '미분류')
  const share = undecidedTotal > 0 ? row.amount / undecidedTotal : null

  async function applyCategory(value: AdjustabilityValue) {
    if (!hasWrite || busy || !category) return
    try {
      const created = await setDefault.mutateAsync({ category_major: category, category_minor: null, adjustability: value })
      toast.success(`'${category}' 카테고리 기본값을 '${ADJUSTABILITY_TEXT[value]}'(으)로 정했습니다`, {
        description: '거래나 정기 지급에서 따로 정한 지출은 그대로입니다.',
        action: {
          label: '되돌리기',
          onClick: () => {
            void deleteDefault.mutateAsync(created.id).then(
              () => toast.success('카테고리 기본값을 지웠습니다'),
              (error: unknown) => toast.error('되돌리지 못했습니다', { description: writeErrorMessage(error) }),
            )
          },
        },
      })
    } catch (error) {
      toast.error('기본값을 저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function applyMerchant(value: AdjustabilityValue) {
    if (merchant == null || !hasWrite || busy) return
    setFailure(null)
    setTooMany(false)
    setLocating(true)
    let labels: TransactionLabels = new Map()
    try {
      labels = await undecidedTransactions(group, scope)
      const ids = [...labels.keys()]
      if (!ids.length) {
        toast.success('미정인 거래가 남아 있지 않습니다')
        return
      }
      if (ids.length > BULK_TRANSACTION_LIMIT) {
        setTooMany(true)
        return
      }
      const result = await bulk.mutateAsync({ transaction_ids: ids, adjustability: value })
      toast.success(`'${merchant}' 거래 ${result.changed_count}건을 '${ADJUSTABILITY_TEXT[value]}'(으)로 정했습니다`, {
        description: '지금 미정인 거래에만 적용했습니다. 새로 가져올 거래는 다시 정해야 합니다.',
        action: result.changed_count === ids.length ? {
          label: '되돌리기',
          onClick: () => {
            void bulk.mutateAsync({ transaction_ids: ids, adjustability: null }).then(
              (undo) => toast.success(`${undo.changed_count}건의 거래에 직접 정한 값을 지웠습니다`),
              (error: unknown) => {
                const rejected = parseBulkRejections(error)
                toast.error('되돌리지 못했습니다', {
                  description: rejected.length
                    ? `아무 거래도 바꾸지 않았습니다. ${rejected.map(({ id, message }) => `거래 #${id}: ${message}`).join(', ')}`
                    : writeErrorMessage(error),
                })
              },
            )
          },
        } : undefined,
      })
    } catch (error) {
      setFailure({ error, labels })
    } finally {
      setLocating(false)
    }
  }

  const registerQuery = new URLSearchParams({
    new: '1',
    category_major: category,
    ...(group.minor ? { category_minor: group.minor } : {}),
    ...(merchant ? { merchant } : {}),
  })
  const byCategory = merchant == null
  const pick = (value: AdjustabilityValue) => void (byCategory ? applyCategory(value) : applyMerchant(value))
  const message = locating || bulk.isPending || tooMany || failure

  return (
    <li className="border-t border-ui-border first:border-t-0">
      <div onClick={rowClick(() => setOpen((value) => !value))} className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3 hover:bg-bg-hover md:grid-cols-[minmax(0,1.2fr)_minmax(80px,1fr)_auto_auto] md:px-[18px]">
        <div className="flex min-w-0 items-center gap-3">
          <IconCircle icon={categoryIcon(group.minor || category)} />
          <div className="min-w-0">
            <h4 className="text-label font-semibold">
              <button type="button" aria-expanded={open} aria-label={`${title} 거래 보기`} onClick={() => setOpen((value) => !value)} className="flex max-w-full items-center gap-1 rounded-sm text-left hover:underline">
                <span className="min-w-0 break-words">{title}</span>
                <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform duration-fast', open && 'rotate-180')} />
              </button>
            </h4>
            <p className="tnum text-caption text-muted-foreground">{byCategory ? '카테고리 전체' : categoryText(category, group.minor)}<Gap />{row.transaction_count.toLocaleString('ko-KR')}건{share != null ? `, 미정의 ${sharePct(share)}` : ''}</p>
          </div>
        </div>
        <span aria-hidden="true" className="hidden h-2 overflow-hidden rounded-full bg-muted md:block"><i className="block h-full rounded-full bg-cell-past" style={{ width: `${Math.max(0, row.amount) / largest * 100}%` }} /></span>
        <p className="tnum text-right text-label font-semibold md:min-w-24">{formatNetWon(row.amount)}</p>
        <div className="col-span-2 flex items-center justify-end gap-1.5 md:col-span-1">
          <Pick label={byCategory ? `카테고리 ${category} 기본값` : `${merchant} 미정 거래`} value={null} disabled={!hasWrite || busy || (byCategory && !category)} onChange={pick}
            options={VALUES.map((value) => ({
              value, label: ADJUSTABILITY_TEXT[value], title: ADJUSTABILITY_HELP[value],
              ariaLabel: byCategory ? `카테고리 ${category} 기본값을 ${ADJUSTABILITY_TEXT[value]}(으)로` : `${merchant} 미정 거래를 ${ADJUSTABILITY_TEXT[value]}(으)로`,
            }))} />
          {merchant ? <Button asChild size="sm" variant="outline"><Link to={`/cleanup/recurring?${registerQuery.toString()}`} aria-label={`${merchant} 정기 지급으로 등록`}><Repeat aria-hidden="true" className="size-3.5" />정기</Link></Button> : null}
        </div>
      </div>
      {message ? <div className="px-4 pb-3 text-caption md:px-[18px]">
        {locating || bulk.isPending ? <p role="status" className="text-muted-foreground">{bulk.isPending ? '저장 중…' : '미정 거래를 찾는 중…'}</p> : null}
        {tooMany ? <p role="alert" className="text-warn">한 번에 {BULK_TRANSACTION_LIMIT}건까지만 저장할 수 있습니다. 거래 보기에서 직접 선택하거나 기간을 좁혀 주세요. 아무 거래도 바꾸지 않았습니다.</p> : null}
        <BulkRejections error={failure?.error} transactionLabels={failure?.labels} />
      </div> : null}
      {open ? <div className="border-t border-ui-border bg-bg-side px-4 py-3 md:px-[18px]"><GroupTransactions key={`${scope.start_date ?? ''}:${scope.end_date ?? ''}`} group={group} scope={scope} /></div> : null}
    </li>
  )
}

const VIEWS = [{ value: 'merchant', label: '거래처별' }, { value: 'category', label: '카테고리별' }] as const
const RANGES = [{ value: 'all', label: '모든 기간' }, { value: 'recent12', label: '최근 12개월' }] as const

/**
 * 분류 큐 (Implentation-plan.md 3.1 작업대) — 조정 가능성이 미정인 지출을 금액이 큰 묶음부터.
 * 반복 여부만 빈 거래는 올리지 않는다(반복은 약정의 속성, 2.2). 시스템은 값을 제안하지 않는다.
 */
export function ClassificationQueue() {
  const [searchParams, setSearchParams] = useSearchParams()
  const view: QueueView = searchParams.get('view') === 'category' ? 'category' : 'merchant'
  const range: QueueRange = searchParams.get('range') === 'recent12' ? 'recent12' : 'all'
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const status = useDataStatus()
  const endPeriod = status.data?.in_progress_period ?? status.data?.as_of.last_closed_period ?? null
  const chartMonths = endPeriod ? lastMonths(endPeriod, 12) : []
  const months = range === 'recent12' && chartMonths.length ? chartMonths : null
  const scope: DateScope = months
    ? {
        start_period: months[0],
        end_period: months[months.length - 1],
        start_date: periodDateRange(months[0]).start_date,
        end_date: periodDateRange(months[months.length - 1]).end_date,
      }
    : {}
  const monthly = useSpendCube(chartMonths.length ? {
    group_by: ['period'], adjustability: 'undecided', start_period: chartMonths[0], end_period: chartMonths[chartMonths.length - 1], limit: 12,
  } : null)
  const query: SpendCubeQuery | null = status.data
    ? {
        group_by: view === 'merchant' ? ['effective_category_major', 'effective_category_minor', 'merchant'] : ['effective_category_major'],
        adjustability: 'undecided',
        ...(scope.start_period ? { start_period: scope.start_period, end_period: scope.end_period } : {}),
        limit: CUBE_LIMIT,
      }
    : null
  const cube = useSpendCube(query)

  function setParam(updates: Record<string, string | null>) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      for (const [key, value] of Object.entries(updates)) {
        if (value === null) next.delete(key)
        else next.set(key, value)
      }
      return next
    }, { replace: true })
  }

  const rows = [...(cube.data?.rows ?? [])].sort((a, b) => b.amount - a.amount || b.transaction_count - a.transaction_count)
  const undecidedTotal = cube.data?.total_amount ?? 0
  const largest = Math.max(1, rows[0]?.amount ?? 0)
  const pageCount = Math.max(1, Math.ceil(rows.length / QUEUE_PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = rows.slice((currentPage - 1) * QUEUE_PAGE_SIZE, currentPage * QUEUE_PAGE_SIZE)
  const rangeLabel = range === 'recent12' ? '최근 12개월' : '모든 기간'
  const share = range === 'all' ? status.data?.adjustability_undecided_share ?? null : null
  const recorded = new Set([...(status.data?.closed_periods ?? []), ...(status.data?.in_progress_period ? [status.data.in_progress_period] : [])])
  const amountByMonth = new Map((monthly.data?.rows ?? []).map((row) => [row.period, row.amount]))
  const points = chartMonths.map((period) => ({ period, amount: amountByMonth.get(period) ?? (recorded.has(period) ? 0 : null) }))

  if (status.isLoading || cube.isLoading) return <ListSkeleton rows={6} />
  if (status.error || cube.error) return <ErrorState message={loadErrorMessage(status.error ?? cube.error)} onRetry={() => { void status.refetch(); void cube.refetch() }} />

  return (
    <PageBody>
      <Figures label="미정 지출 요약" items={[
        { label: '아직 정하지 않은 지출', value: formatNetWon(undecidedTotal), note: share != null ? `전체 지출의 ${sharePct(share)}` : rangeLabel },
        { label: '남은 묶음', value: `${rows.length.toLocaleString('ko-KR')}개`, note: rows.length >= CUBE_LIMIT ? `금액이 큰 ${CUBE_LIMIT.toLocaleString('ko-KR')}개까지` : rangeLabel },
      ]} />
      {points.length > 0 && !monthly.error && points.some((point) => point.amount) ? (
        <Section level={3} title="달별 미정 금액" description="최근 12개월에서 아직 정하지 않은 지출입니다.">
          <Panel className="p-4 md:p-5"><MonthBars name="달별 미정 금액" points={points} highlight={endPeriod ?? undefined} /></Panel>
        </Section>
      ) : null}
      <Section
        level={3}
        title="줄이지 않을 지출인가요, 줄일 수 있는 지출인가요?"
        description={`보호는 줄이지 않기로 한 지출, 조정 가능은 줄일 수 있는 지출입니다. ${view === 'merchant'
          ? '고르면 그 거래처의 지금 미정 거래에만 적용됩니다.'
          : '고르면 그 카테고리의 기본값이 되어 지난 거래와 앞으로 가져올 거래에 적용됩니다.'}`}
        help="금액이 큰 묶음부터 보여 주며, 값은 직접 고릅니다. 거래나 정기 지급에서 따로 정한 값이 있으면 카테고리 기본값보다 그 값이 먼저입니다."
        action={<>
          <SegmentedControl ariaLabel="묶는 방법" options={VIEWS} value={view} onChange={(next) => setParam({ view: next === 'merchant' ? null : next, page: null })} />
          <SegmentedControl ariaLabel="기간" options={RANGES} value={range} onChange={(next) => setParam({ range: next === 'all' ? null : next, page: null })} />
        </>}
      >
        {rows.length === 0 ? (
          <Panel className="p-5"><EmptyState message={status.data?.as_of.transaction_as_of ? '조정 가능성이 미정인 지출이 없습니다.' : '아직 가져온 거래가 없습니다.'} /></Panel>
        ) : <>
          <Panel>
            <ul aria-label="분류 큐">
              {pageRows.map((row) => <QueueRow key={groupKey(row)} row={row} view={view} undecidedTotal={undecidedTotal} largest={largest} scope={scope} />)}
            </ul>
          </Panel>
          <Pagination page={currentPage} perPage={QUEUE_PAGE_SIZE} total={rows.length} onPageChange={(next) => setParam({ page: next === 1 ? null : String(next) })} />
        </>}
      </Section>
    </PageBody>
  )
}
