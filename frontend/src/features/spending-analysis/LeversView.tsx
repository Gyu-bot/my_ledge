import { TitledCard } from '../../components/ui/card'
import { useReadSpendCube } from '../../hooks/useMetrics'
import { useRecurringCommitments } from '../../hooks/useNature'
import { SpendingReferenceCard } from '../analysis/SpendingReferenceCard'
import { lastMonths } from '../analysis/periods'
import { recurringCommitmentName } from '../classification/membership'
import { DataTable, QueryMessage, SignedBars } from './AnalysisPrimitives'
import { cubeParams, percent, won, type AnalysisBasis } from './analysisModel'

const buckets = [
  { id: 'protected', name: '보호', color: 'var(--ds-flow-protected)' },
  { id: 'recurring', name: '조정 가능 정기', color: 'var(--ds-flow-adjustable-recurring)' },
  { id: 'ad-hoc', name: '조정 가능 수시', color: 'var(--ds-flow-adjustable)' },
  { id: 'undecided', name: '미정', color: 'var(--ds-flow-undecided)' },
] as const

export function LeversView({ basis, observed }: { basis: AnalysisBasis; observed: boolean }) {
  const windowStart = lastMonths(basis.period, 12)[0]
  const split = useReadSpendCube({ ...cubeParams(basis), group_by: ['adjustability', 'commitment_kind'], limit: 100 })
  const annual = useReadSpendCube({
    ...cubeParams(basis), start_period: windowStart, group_by: ['recurring_commitment_id'], commitment_kind: 'recurring', limit: 2000,
  })
  const commitments = useRecurringCommitments()
  const registered = commitments.data?.items.filter((item) => item.adjustability === 'adjustable') ?? []
  const annualItems = new Map(annual.data?.data.rows.map((row) => [row.recurring_commitment_id, row]))
  const totals = new Map<typeof buckets[number]['id'], number>()
  for (const row of split.data?.data.rows ?? []) {
    const id = row.adjustability === 'protected' ? 'protected' : row.adjustability === 'adjustable' ? (row.commitment_kind === 'recurring' ? 'recurring' : 'ad-hoc') : 'undecided'
    totals.set(id, (totals.get(id) ?? 0) + row.amount)
  }
  const parts = buckets.map((bucket) => ({ ...bucket, amount: totals.get(bucket.id) ?? 0 }))
  const total = split.data?.data.total_amount ?? 0
  const hasRefund = parts.some((part) => part.amount < 0)
  const reconciled = !split.data?.data.truncated && parts.reduce((sum, part) => sum + part.amount, 0) === total
  return <div className="grid min-w-0 gap-4">
    <TitledCard title="지출을 줄일 수 있는 범위" description="선택한 범위의 결제에서 환불을 뺀 뒤, 지급 형태와 조정 가능성으로 나눕니다.">
      <QueryMessage loading={split.isLoading} error={split.error} retry={() => void split.refetch()} />
      {split.data && (!observed ? <p className="text-sm text-muted-foreground">자료 없음</p> : !reconciled ? (
        <p role="status" className="text-sm text-warn">내역이 일부만 반환되어 분할을 표시하지 않습니다.</p>
      ) : hasRefund ? <>
        <p className="mb-2 text-sm text-warn">순환급이 있는 구간은 비중 대신 부호 있는 금액으로 표시합니다.</p>
        <SignedBars items={parts.map((part) => ({ ...part, signed: true }))} />
      </> : <>
        <div className="mb-3 flex h-4 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
          {parts.map((part) => <div key={part.id} className="h-full" style={{ width: total > 0 ? `${part.amount / total * 100}%` : 0, background: part.color }} />)}
        </div>
        <DataTable label="조정 가능성 합계" headers={['구간', '순액', '비중']} rows={parts.map((part) => ({ key: part.id, cells: [
          <span className="inline-flex items-center gap-1.5"><span className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: part.color }} aria-hidden="true" />{part.name}</span>,
          won(part.amount), percent(total > 0 ? part.amount / total : null),
        ] }))} />
      </>)}
    </TitledCard>
    <TitledCard title="조정 가능으로 등록한 정기 지급 · 구독" summary={`${windowStart} ~ ${basis.period}`} description="등록 약정에 실제로 귀속된 12개월 관측 순액입니다. 월 예상액을 곱한 값이 아닙니다.">
      <QueryMessage loading={annual.isLoading || commitments.isLoading} error={annual.error ?? commitments.error} retry={() => { void annual.refetch(); void commitments.refetch() }} />
      {annual.data?.data.truncated && <p role="note" className="text-sm text-warn">서버가 반환하지 않은 묶음은 금액을 표시하지 않습니다.</p>}
      {annual.data && commitments.data && (registered.length > 0 ? <DataTable label="정기 지급 12개월 관측 합계" headers={['등록 묶음', '주기', '12개월 관측 합계']} rows={registered
        .slice().sort((a, b) => (annualItems.get(b.id)?.amount ?? -Infinity) - (annualItems.get(a.id)?.amount ?? -Infinity))
        .map((item) => ({
          key: String(item.id), cells: [
            recurringCommitmentName(item),
            item.cycle === 'monthly' ? '매월' : item.cycle === 'yearly' ? '매년' : item.cycle === 'n_times' ? '횟수 약정' : '미정',
            annualItems.has(item.id) ? won(annualItems.get(item.id)?.amount) : annual.data?.data.truncated ? '표시 범위 밖' : '관측 없음',
          ],
        }))} /> : <p className="text-sm text-muted-foreground">조정 가능으로 등록한 정기 지급이 없습니다.</p>)}
    </TitledCard>
    <SpendingReferenceCard period={basis.period} />
  </div>
}
