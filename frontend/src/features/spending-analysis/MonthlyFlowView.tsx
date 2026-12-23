import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { Figures, Panel, Section } from '../../ds/layout'
import { axisWon } from '../../ds/ticks'
import { useMonthlyFlow } from '../../hooks/useMetrics'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import type { MonthlyFlowMonth } from '../../types/metrics'
import { formatPeriodKo, lastMonths } from '../analysis/periods'
import { QueryMessage } from './AnalysisPrimitives'
import { SwatchLegend } from './CategoryCharts'
import { percent, signedWon, won, type AnalysisBasis } from './analysisModel'

const SURPLUS = 'var(--ds-chart-5)'
const SHORT = 'var(--ds-warn-fg)'
const OUT = 'var(--ds-chart-axis)'

interface Point { period: string; month?: MonthlyFlowMonth }
interface GapPoint { x: number; point?: Point; income: number | null; outflow: number | null; surplus: [number, number] | null; short: [number, number] | null }

/** 두 선이 엇갈리는 자리를 넣어, 남은 구간과 더 쓴 구간이 정확히 갈리게 한다. */
function gapPoints(points: Point[]): GapPoint[] {
  return points.flatMap((point, x): GapPoint[] => {
    const month = point.month
    if (!month) return [{ x, point, income: null, outflow: null, surplus: null, short: null }]
    const income = month.income_total
    const outflow = month.total_outflow
    const here: GapPoint = { x, point, income, outflow, surplus: income >= outflow ? [outflow, income] : null, short: income <= outflow ? [income, outflow] : null }
    const next = points[x + 1]?.month
    if (!next) return [here]
    const gap = income - outflow
    const nextGap = next.income_total - next.total_outflow
    if (gap * nextGap >= 0) return [here]
    const at = gap / (gap - nextGap)
    const value = income + (next.income_total - income) * at
    return [here, { x: x + at, income: value, outflow: value, surplus: [value, value], short: [value, value] }]
  })
}

function MonthTip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: { point?: Point } }> }) {
  const point = payload?.[0]?.payload?.point
  if (!active || !point) return null
  const month = point.month
  return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background">
    <p className="font-semibold">{formatPeriodKo(point.period)}</p>
    {month ? <><p>들어온 돈 {won(month.income_total)}</p><p>나간 돈 {won(month.total_outflow)}</p><p>남은 돈 {signedWon(month.residual)}</p><p>잔여율 {percent(month.residual_rate)}</p></> : <p>자료 없음</p>}
  </div>
}

export function MonthlyFlowView({ closedPeriod, basis }: { closedPeriod: string; basis: AnalysisBasis }) {
  const wide = useMediaQuery('(min-width: 560px)', true)
  const periods = lastMonths(closedPeriod, 12)
  const query = useMonthlyFlow({ start_period: periods[0], end_period: closedPeriod })
  const closed = new Map(query.data?.items.filter((item) => item.month_status === 'closed').map((item) => [item.period, item]))
  const points: Point[] = periods.map((period) => ({ period, month: closed.get(period) }))
  const lastSix = points.slice(-6).flatMap((point) => point.month ?? [])
  const latest = closed.get(closedPeriod)
  const total = lastSix.reduce((sum, month) => sum + month.residual, 0)
  const recorded = points.flatMap((point) => point.month ?? [])
  const missing = points.filter((point) => !point.month)

  if (query.isLoading || query.error) return <QueryMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />

  const label = (period: string) => `${Number(period.slice(5))}${wide ? '월' : ''}`
  const narrowed = basis.one_off !== 'include' || basis.spend_scope !== 'total'
  const values = recorded.flatMap((month) => [month.income_total, month.total_outflow])
  const span = Math.max(...values, 0) - Math.min(...values, 0)
  // 끝에서 두 선이 붙어 있으면 글이 겹치므로 색 설명만 남긴다.
  const endLabels = wide && latest != null && span > 0 && Math.abs(latest.income_total - latest.total_outflow) / span > 0.08
  const endLabel = (text: string) => ({ index, x, y }: { index?: number; x?: number | string; y?: number | string }) => endLabels && index === gapPoints(points).length - 1
    ? <text x={Number(x) + 10} y={Number(y) + 4} className="fill-foreground text-micro">{text}</text> : null

  return <>
    <Figures label="최근 6개월 남은 돈" items={[
      { label: '최근 6개월에 남은 돈', value: lastSix.length ? signedWon(total) : '자료 없음', note: `${formatPeriodKo(periods[6])}부터 ${Number(closedPeriod.slice(5))}월까지` },
      { label: '한 달 평균', value: lastSix.length ? signedWon(Math.round(total / lastSix.length)) : '자료 없음', note: `기록이 있는 ${lastSix.length}개월`, help: '자료가 없는 달은 0원으로 세지 않고, 기록이 있는 달 수로만 나눕니다.' },
      { label: `${Number(closedPeriod.slice(5))}월 잔여율`, value: latest?.residual_rate == null ? '자료 없음' : percent(latest.residual_rate), note: '들어온 돈에서 남은 비율' },
    ]} />
    {recorded.length === 0 ? <Panel className="p-5 text-label text-muted-foreground">최근 12개월에 마감된 기록이 없습니다.</Panel> : <>
      <Section title="들어온 돈과 나간 돈" description={<>두 선 사이가 그 달에 남은 돈입니다.{narrowed && ' 일회성과 대출을 모두 넣은 값입니다.'}</>}
        help="남은 돈은 항상 들어온 돈에서 나간 돈 전부를 뺀 값입니다. 다른 탭에서 고른 일회성·대출 조건은 여기에 적용하지 않습니다.">
        <Panel className="grid gap-3.5 p-4 md:p-5">
          <SwatchLegend label="선과 채운 색 설명" items={[[SURPLUS, '들어온 돈, 남은 만큼 채움'], [OUT, '나간 돈'], [SHORT, '! 더 쓴 구간']]} />
          <p className="sr-only">기록이 있는 {recorded.length}개월 중 들어온 돈보다 더 쓴 달은 {recorded.filter((month) => month.residual < 0).length}개월입니다. 달마다의 금액은 아래 표에 있습니다.</p>
          <ChartContainer config={{}} className="h-72">
            <ComposedChart data={gapPoints(points)} accessibilityLayer={false} margin={{ top: 10, right: endLabels ? 66 : 12, bottom: 0, left: wide ? 0 : 12 }}>
              <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
              <XAxis dataKey="x" type="number" domain={[0, 11]} ticks={periods.map((_, index) => index)} interval={0} axisLine={false} tickLine={false} padding={{ left: 12, right: 0 }} tickFormatter={(index: number) => label(periods[index])} />
              <YAxis width={wide ? 52 : 0} hide={!wide} tickCount={4} domain={['auto', 'auto']} axisLine={false} tickLine={false} tickFormatter={axisWon} />
              <ChartTooltip cursor={{ stroke: 'var(--ds-chart-axis)', strokeOpacity: 0.4 }} filterNull={false} content={<MonthTip />} />
              <Area dataKey="surplus" type="linear" stroke="none" fill={SURPLUS} fillOpacity={0.16} activeDot={false} isAnimationActive={false} />
              <Area dataKey="short" type="linear" stroke="none" fill={SHORT} fillOpacity={0.2} activeDot={false} isAnimationActive={false} />
              <Line dataKey="income" type="linear" stroke={SURPLUS} strokeWidth={2} dot={missing.length > 0 ? { r: 2.5 } : false} isAnimationActive={false} label={endLabel('들어온 돈')} />
              <Line dataKey="outflow" type="linear" stroke={OUT} strokeWidth={2} dot={missing.length > 0 ? { r: 2.5 } : false} isAnimationActive={false} label={endLabel('나간 돈')} />
            </ComposedChart>
          </ChartContainer>
          {missing.length > 0 && <p className="text-caption text-muted-foreground">자료 없음 · {missing.map((point) => formatPeriodKo(point.period)).join(', ')}</p>}
        </Panel>
      </Section>
      <Section title="잔여율" description="들어온 돈 중 남은 비율입니다. 선 아래는 더 쓴 달입니다.">
        <Panel className="p-4 md:p-5">
          <ChartContainer config={{}} className="h-44">
            <BarChart data={points.map((point) => ({ period: point.period, point, rate: point.month?.residual_rate ?? null }))} accessibilityLayer={false} margin={{ top: 20, right: 0, bottom: 14, left: 0 }}>
              <XAxis dataKey="period" interval={0} axisLine={false} tickLine={false} tickFormatter={label} tickMargin={10} />
              <YAxis hide domain={['auto', 'auto']} />
              <ReferenceLine y={0} stroke="var(--ds-chart-axis)" strokeOpacity={0.45} />
              <ChartTooltip cursor={{ fill: 'var(--ds-chart-grid)', fillOpacity: 0.5 }} filterNull={false} content={<MonthTip />} />
              <Bar dataKey="rate" radius={3} maxBarSize={30} isAnimationActive={false}>
                {points.map((point) => <Cell key={point.period} fill={(point.month?.residual_rate ?? 0) < 0 ? SHORT : SURPLUS} />)}
                <LabelList dataKey="rate" position="top" className="fill-foreground tnum" formatter={(value) => typeof value === 'number' ? `${Math.round(value * 100)}${wide ? '%' : ''}` : ''} />
              </Bar>
            </BarChart>
          </ChartContainer>
        </Panel>
      </Section>
    </>}
    <Section title="달별 값">
      <Panel className="overflow-x-auto px-4 py-2 md:px-5">
        <table aria-label="달별 값" className="tnum w-full min-w-[46rem] text-right text-label">
          <thead className="text-caption text-muted-foreground"><tr className="border-b border-ui-border">
            {['달', '들어온 돈', '약정', '보호', '조정 가능', '미정', '나간 돈', '남은 돈'].map((head, index) => <th key={head} scope="col" className={index === 0 ? 'py-2 text-left font-normal' : 'py-2 pl-3 font-normal'}>{head}</th>)}
          </tr></thead>
          <tbody>{[...points].reverse().map(({ period, month }) => <tr key={period} className="border-b border-ui-border last:border-b-0">
            <th scope="row" className="whitespace-nowrap py-2 text-left font-normal">{formatPeriodKo(period)}</th>
            {month ? <>
              {[month.income_total, month.committed_total, month.ad_hoc_protected_total, month.ad_hoc_adjustable_total, month.undecided_total, month.total_outflow].map((value, index) => <td key={index} className="whitespace-nowrap py-2 pl-3">{won(value)}</td>)}
              <td className={month.residual < 0 ? 'whitespace-nowrap py-2 pl-3 font-semibold text-warn' : 'whitespace-nowrap py-2 pl-3 font-semibold'}>{signedWon(month.residual)}</td>
            </> : <td colSpan={7} className="py-2 pl-3 text-muted-foreground">자료 없음</td>}
          </tr>)}</tbody>
        </table>
      </Panel>
    </Section>
  </>
}
