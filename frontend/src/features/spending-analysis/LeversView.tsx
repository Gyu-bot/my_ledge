import { InfoTooltip } from '../../components/ui/info-tooltip'
import { CELL_CLASS, type CellTone } from '../../ds/cells'
import { categoryIcon } from '../../ds/categoryIcon'
import { CellTips, ItemTitle, Panel, Section } from '../../ds/layout'
import { ListSkeleton, RowsSkeleton, Skeleton } from '../../ds/Skeleton'
import { useMonthlyFlow, useReadSpendCube } from '../../hooks/useMetrics'
import { useRecurringCommitments } from '../../hooks/useNature'
import { cn } from '../../lib/utils'
import { SpendingReferenceCard } from '../analysis/SpendingReferenceCard'
import { formatPeriodKo, lastMonths } from '../analysis/periods'
import { recurringCommitmentName } from '../classification/membership'
import { QueryMessage, SignedBars } from './AnalysisPrimitives'
import { NewPurchaseCard } from './NewPurchaseCard'
import { cubeParams, percent, won, type AnalysisBasis } from './analysisModel'

const BUCKETS = [
  { id: 'protected', name: '보호', color: 'var(--ds-chart-1)', note: '대출·할부와 줄이지 않기로 정한 지출' },
  { id: 'recurring', name: '조정 가능한 정기 지급', color: 'var(--ds-flow-adjustable)', note: '줄일 수 있다고 정한 구독과 정기 지급' },
  { id: 'ad-hoc', name: '그때그때 쓴 조정 가능', color: 'var(--ds-flow-adjustable-recurring)', note: '줄일 수 있다고 정한 그 밖의 지출' },
  { id: 'undecided', name: '미정', color: 'var(--ds-flow-undecided)', note: '아직 정하지 않은 지출' },
] as const
const CYCLE: Record<string, string> = { monthly: '매월', yearly: '매년', n_times: '횟수 약정' }
const RECURRING_GRID = 'md:grid-cols-[minmax(0,1.2fr)_minmax(180px,1fr)_112px]'

function Split({ basis, observed }: { basis: AnalysisBasis; observed: boolean }) {
  const split = useReadSpendCube({ ...cubeParams(basis), group_by: ['adjustability', 'commitment_kind'], limit: 100 })
  const totals = new Map<typeof BUCKETS[number]['id'], number>()
  for (const row of split.data?.data.rows ?? []) {
    const id = row.adjustability === 'protected' ? 'protected' : row.adjustability === 'adjustable' ? (row.commitment_kind === 'recurring' ? 'recurring' : 'ad-hoc') : 'undecided'
    totals.set(id, (totals.get(id) ?? 0) + row.amount)
  }
  const parts = BUCKETS.map((bucket) => ({ ...bucket, amount: totals.get(bucket.id) ?? 0 }))
  const total = split.data?.data.total_amount ?? 0
  const hasRefund = parts.some((part) => part.amount < 0)
  const reconciled = !split.data?.data.truncated && parts.reduce((sum, part) => sum + part.amount, 0) === total
  const adjustable = (totals.get('recurring') ?? 0) + (totals.get('ad-hoc') ?? 0)
  const ready = split.data != null && observed && reconciled
  const share = !hasRefund && total > 0 ? percent(adjustable / total) : null
  return <Section title={ready ? `줄일 수 있는 돈 ${won(adjustable)}` : '줄일 수 있는 돈'}
    description={ready ? `${formatPeriodKo(basis.period)}에 나간 돈 ${won(total)}${share ? `의 ${share}` : ' 가운데'}` : split.isLoading ? <Skeleton className="my-0.5 h-3.5 w-52" /> : undefined}
    help="결제에서 환불을 뺀 뒤, 직접 정한 조정 가능성과 정기 지급 여부로 나눕니다.">
    <Panel className="grid gap-5 p-4 md:p-5">
      {split.isLoading ? <div role="status" aria-label="불러오는 중"><Skeleton className="h-[363px] sm:h-[196px] xl:h-[118px]" /></div> : <QueryMessage error={split.error} retry={() => void split.refetch()} />}
      {split.data && (!observed ? <p className="text-label text-muted-foreground">자료 없음</p> : !reconciled ? (
        <p role="status" className="text-label text-warn">내역이 일부만 와서 나눈 값을 표시하지 않습니다.</p>
      ) : hasRefund ? <>
        <p className="text-label text-warn">돌려받은 돈이 더 많은 구간이 있어 비중 대신 부호 있는 금액으로 표시합니다.</p>
        <SignedBars items={parts.map((part) => ({ ...part, signed: true }))} />
      </> : <>
        <div aria-hidden="true" className="flex h-8 gap-0.5 overflow-hidden bg-muted">
          {total > 0 && parts.map((part) => part.amount > 0 && <i key={part.id} className="h-full" style={{ width: `${part.amount / total * 100}%`, background: part.color }} />)}
        </div>
        <dl aria-label="조정 가능성 합계" className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
          {parts.map((part) => <div key={part.id} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-label"><i aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: part.color }} />{part.name}<InfoTooltip label={part.name} content={part.note} /></dt>
            <dd className="tnum text-title font-medium">{won(part.amount)}</dd>
            <dd className="tnum text-caption text-muted-foreground">{percent(total > 0 ? part.amount / total : null)}</dd>
          </div>)}
        </dl>
      </>)}
    </Panel>
  </Section>
}

function AdjustableRecurring({ basis, observed }: { basis: AnalysisBasis; observed: Set<string> }) {
  const months = lastMonths(basis.period, 12)
  const annual = useReadSpendCube({
    ...cubeParams(basis), start_period: months[0], group_by: ['period', 'recurring_commitment_id'], commitment_kind: 'recurring', limit: 2000,
  })
  const commitments = useRecurringCommitments()
  const registered = commitments.data?.items.filter((item) => item.adjustability === 'adjustable') ?? []
  const byItem = new Map<number, Map<string, number>>()
  for (const row of annual.data?.data.rows ?? []) {
    if (row.recurring_commitment_id == null || row.period == null) continue
    const cells = byItem.get(row.recurring_commitment_id) ?? new Map<string, number>()
    cells.set(row.period, row.amount)
    byItem.set(row.recurring_commitment_id, cells)
  }
  const truncated = annual.data?.data.truncated === true
  const totalOf = (id: number) => truncated || !byItem.has(id) ? null : [...(byItem.get(id)?.values() ?? [])].reduce((sum, value) => sum + value, 0)
  const items = registered.map((item) => ({ item, cells: byItem.get(item.id), total: totalOf(item.id) })).sort((a, b) => (b.total ?? -Infinity) - (a.total ?? -Infinity))
  return <Section title="조정 가능한 정기 지급" className="content-start" help={`${formatPeriodKo(months[0])}부터 12개월 동안 실제로 연결된 거래의 순액입니다. 월 예상액에 12를 곱한 값이 아닙니다.`}>
    {annual.isLoading || commitments.isLoading ? <RowsSkeleton rows={5} height={62} /> : <QueryMessage error={annual.error ?? commitments.error} retry={() => { void annual.refetch(); void commitments.refetch() }} />}
    {truncated && <p role="note" className="text-label text-warn">서버가 일부만 돌려주어 12개월 합계를 표시하지 않습니다.</p>}
    {annual.data && commitments.data && (items.length > 0 ? <Panel><ul aria-label="정기 지급 12개월 기록 합계">
      {items.map(({ item, cells, total }) => {
        const name = recurringCommitmentName(item)
        const seen = months.filter((month) => (cells?.get(month) ?? 0) !== 0)
        return <li key={item.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 border-t border-ui-border px-4 py-3 first:border-t-0', RECURRING_GRID)}>
          <ItemTitle icon={categoryIcon(`${item.category_major ?? ''} ${name}`)} title={name} sub={(item.cycle && CYCLE[item.cycle]) ?? '주기 미정'} />
          <CellTips className="col-span-2 row-start-2 md:col-span-1 md:row-start-auto">
            <div role="img" aria-label={truncated ? `${name} 12개월 기록 일부만 표시` : `${name} 12개월 중 ${seen.length}개월에 나감`} className="grid grid-cols-12 gap-[3px]">
              {months.map((month) => {
                const amount = cells?.get(month) ?? 0
                const tone: CellTone = amount !== 0 ? 'on' : observed.has(month) && !truncated ? 'empty' : 'missing'
                return <i key={month} data-tip={`${formatPeriodKo(month)}, ${amount !== 0 ? won(amount) : tone === 'missing' ? '자료 없음' : '지출 없음'}`} className={cn('h-4 rounded-[3px]', CELL_CLASS[tone])} />
              })}
            </div>
          </CellTips>
          <p className="tnum col-start-2 row-start-1 text-right text-label font-semibold md:col-start-auto md:row-start-auto">{total != null ? won(total) : truncated ? '표시 안 함' : '기록 없음'}</p>
        </li>
      })}
    </ul></Panel> : <Panel className="p-5 text-label text-muted-foreground">조정 가능으로 등록한 정기 지급이 없습니다.</Panel>)}
  </Section>
}

export function LeversView({ basis, observed }: { basis: AnalysisBasis; observed: Set<string> }) {
  const flow = useMonthlyFlow({ start_period: basis.period, end_period: basis.period })
  const month = flow.data?.items.find((item) => item.period === basis.period) ?? null
  return <>
    <Split basis={basis} observed={observed.has(basis.period)} />
    <div className="grid min-w-0 gap-7 md:gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-4 [&>*]:min-w-0">
      <AdjustableRecurring basis={basis} observed={observed} />
      {flow.isLoading || flow.error ? <Section title="할부를 빼고 보면" className="content-start">{flow.isLoading ? <Panel className="p-4 md:p-5"><ListSkeleton rows={6} /></Panel> : <QueryMessage error={flow.error} retry={() => void flow.refetch()} />}</Section> : <NewPurchaseCard key={basis.period} month={month} />}
    </div>
    <SpendingReferenceCard period={basis.period} />
  </>
}
