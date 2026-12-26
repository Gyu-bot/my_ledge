import { Bar, CartesianGrid, ComposedChart, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { formatNetWon } from '../../ds/format'
import { Panel, Section, SwatchLegend } from '../../ds/layout'
import { ChartSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { axisWon } from '../../ds/ticks'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { useTransferPurposeList } from '../../hooks/useMetrics'
import type { TransferPurpose } from '../../types/metrics'
import { formatPeriodKo, periodDateRange } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { DataTable } from '../spending-analysis/AnalysisPrimitives'

const LIMIT = 2000
const SERIES: Array<{ purpose: TransferPurpose; name: string; color: string }> = [
  { purpose: 'investment', name: '투자', color: 'var(--ds-chart-1)' },
  { purpose: 'savings', name: '저축', color: 'var(--ds-chart-3)' },
  { purpose: 'internal_move', name: '계좌 간 이동', color: 'var(--ds-cell-past)' },
  { purpose: 'card_payment', name: '카드결제대금', color: 'var(--ds-chart-5)' },
  { purpose: 'loan_principal', name: '대출 원금 상환', color: 'var(--ds-chart-7)' },
  { purpose: 'undecided', name: '목적 미정', color: 'var(--ds-flow-undecided)' },
]

type Point = { period: string; total: number } & Record<TransferPurpose, number>

/** 달마다 보낸 이체를 목적으로 나눈 막대. 받은 이체는 "어디로 갔나"가 아니므로 세지 않는다. 달을 아직 모르면 자리만 잡는다. */
export function TransferChart({ months }: { months: string[] | null }) {
  return (
    <Section level={3} title="최근 12개월에 보낸 이체"
      help="이체는 수입이나 지출로 세지 않습니다. 받은 이체는 넣지 않습니다. 내 계좌 두 개가 모두 장부에 있으면 보낸 쪽만 한 번 셉니다.">
      <Panel className="flex min-h-[348px] flex-col gap-3.5 p-4 md:p-5">
        {months ? <Bars months={months} /> : <ChartSkeleton height={306} />}
      </Panel>
    </Section>
  )
}

function Bars({ months }: { months: string[] }) {
  const wide = useMediaQuery('(min-width: 560px)', true)
  const list = useTransferPurposeList({
    start_date: periodDateRange(months[0]).start_date,
    end_date: periodDateRange(months[months.length - 1]).end_date,
    purpose: undefined,
    limit: LIMIT,
  })
  const points = months.map((period): Point => ({ period, total: 0, investment: 0, savings: 0, internal_move: 0, card_payment: 0, loan_principal: 0, undecided: 0 }))
  const byPeriod = new Map(points.map((point) => [point.period, point]))
  for (const item of list.data?.items ?? []) {
    const point = byPeriod.get(item.date.slice(0, 7))
    if (!item.effective || item.amount >= 0 || !point) continue
    point[item.purpose ?? 'undecided'] -= item.amount
    point.total -= item.amount
  }

  function Tip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: Point }> }) {
    const point = payload?.[0]?.payload
    if (!active || !point) return null
    return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background">
      <p className="font-semibold">{formatPeriodKo(point.period)} {formatNetWon(point.total)}</p>
      {SERIES.map(({ purpose, name }) => point[purpose] ? <p key={purpose}>{name} {formatNetWon(point[purpose])}</p> : null)}
    </div>
  }

  if (list.isLoading) return <ChartSkeleton height={306} />
  if (list.error || !list.data) return <ErrorState message={loadErrorMessage(list.error)} onRetry={() => void list.refetch()} />
  return (
    <>
        <SwatchLegend label="이체 목적 색 설명" items={SERIES.map((item) => [item.color, item.name])} />
        <ChartContainer config={{}} className="h-60">
          <ComposedChart data={points} accessibilityLayer={false} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} barCategoryGap="24%">
            <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
            <XAxis dataKey="period" interval={0} axisLine={false} tickLine={false} tickFormatter={(period: string) => wide ? `${Number(period.slice(5))}월` : String(Number(period.slice(5)))} />
            <YAxis width={wide ? 52 : 0} hide={!wide} tickCount={4} axisLine={false} tickLine={false} tickFormatter={axisWon} />
            <ChartTooltip cursor={{ fill: 'var(--ds-chart-grid)', fillOpacity: 0.5 }} content={<Tip />} />
            {SERIES.map((item) => <Bar key={item.purpose} dataKey={item.purpose} stackId="purpose" fill={item.color} stroke="var(--ds-bg-surface)" strokeWidth={1.5} maxBarSize={38} isAnimationActive={false} />)}
          </ComposedChart>
        </ChartContainer>
        {list.data.items.length >= LIMIT ? <p className="text-caption text-muted-foreground">이체가 많아 금액이 큰 {LIMIT.toLocaleString('ko-KR')}건까지만 그렸습니다.</p> : null}
        <DataTable collapsed label="달별 보낸 이체" headers={['달', ...SERIES.map((item) => item.name), '합계']} rows={points.map((point) => ({
          key: point.period, cells: [formatPeriodKo(point.period), ...SERIES.map((item) => formatNetWon(point[item.purpose])), formatNetWon(point.total)],
        }))} />
    </>
  )
}
