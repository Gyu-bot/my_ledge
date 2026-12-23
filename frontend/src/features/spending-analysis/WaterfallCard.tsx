import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { Panel, Section, SwatchLegend } from '../../ds/layout'
import { ChartSkeleton } from '../../ds/Skeleton'
import { axisWon, niceTicks } from '../../ds/ticks'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { DataTable, QueryMessage } from './AnalysisPrimitives'
import { baselineName, signedWon, waterfallSteps, type ContributionData, type WaterfallStep } from './analysisModel'

const UP = 'var(--ds-chart-2)'
const DOWN = 'var(--ds-chart-1)'
const SUM = 'var(--ds-chart-axis)'
const colorOf = (step: WaterfallStep) => step.kind === 'total' ? SUM : step.amount > 0 ? UP : DOWN
const signedAxis = (value: number, wide: boolean) => `${value > 0 ? '+' : ''}${axisWon(!wide && Math.abs(value) >= 10_000 ? Math.round(value / 10_000) * 10_000 : value)}`

function StepTip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: WaterfallStep }> }) {
  const step = payload?.[0]?.payload
  if (!active || !step) return null
  return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background"><p className="font-semibold">{step.label}</p><p>{signedWon(step.amount)}</p></div>
}

/** 카테고리마다 기준과 얼마나 다른지 0에서부터 이어 붙인다. */
export function WaterfallCard({ data, loading, error, retry }: { data?: ContributionData; loading?: boolean; error?: unknown; retry: () => void }) {
  const wide = useMediaQuery('(min-width: 560px)', true)
  const steps = data ? waterfallSteps(data) : []
  const deltas = steps.filter((step) => step.kind === 'delta')
  const elapsed = data?.comparison.partial_month_handling === 'same_elapsed_days'
  const name = data ? baselineName(data.comparison.baseline_method, elapsed) : '기준'
  const missing = !data || data.comparison.baseline_status === 'none'
  const ticks = niceTicks(Math.min(0, ...steps.map((step) => step.end)), Math.max(0, ...steps.map((step) => step.end)), 3)
  const nameLength = wide ? 5 : 3
  const short = (id: string) => {
    if (id === '__synthetic_other__') return '그 밖'
    if (id === '__total__') return wide ? '더한 값' : '합계'
    const label = steps.find((step) => step.id === id)?.label ?? ''
    return label.length > nameLength ? `${label.slice(0, nameLength)}…` : label
  }
  return <Section title="무엇이 달라졌나" description={`카테고리마다 ${name}과 비교한 차이입니다.`}
    help={data?.comparison.baseline_method === 'median_of_recent_closed_months' ? '중앙값은 카테고리마다 따로 구하므로, 차이를 모두 더한 값은 전체 차이와 다를 수 있습니다.' : undefined}>
    <Panel className="flex flex-col gap-3.5 p-4 md:p-5">
      {loading ? <Panel className="p-4 md:p-5"><ChartSkeleton height={288} /></Panel> : error ? <QueryMessage error={error} retry={retry} /> : !steps.length ? (
        <p role="status" className="text-label text-muted-foreground">{missing ? `${name} 자료가 없어 비교하지 않습니다.` : '비교 자료 없음'}</p>
      ) : deltas.length === 0 ? <p className="text-label text-muted-foreground">{name}과 달라진 카테고리가 없습니다.</p> : <>
        <SwatchLegend label="막대 색 설명" items={[[UP, '늘어난 지출 (+)'], [DOWN, '줄어든 지출 (-)'], [SUM, '더한 값']]} />
        <ChartContainer config={{}} className="h-72">
          <ComposedChart data={steps.map((step) => ({ ...step, range: [Math.min(step.start, step.end), Math.max(step.start, step.end)] }))} accessibilityLayer={false} margin={{ top: 20, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
            <XAxis dataKey="id" interval={0} axisLine={false} tickLine={false} tickFormatter={short} />
            <YAxis width={wide ? 52 : 0} hide={!wide} ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} axisLine={false} tickLine={false} tickFormatter={axisWon} />
            <ReferenceLine y={0} stroke="var(--ds-chart-axis)" strokeOpacity={0.5} />
            {steps.slice(0, -1).map((step, index) => <ReferenceLine key={step.id} stroke="var(--ds-chart-axis)" strokeOpacity={0.6} strokeDasharray="3 3" segment={[{ x: step.id, y: step.end }, { x: steps[index + 1].id, y: step.end }]} />)}
            <ChartTooltip cursor={{ fill: 'var(--ds-chart-grid)', fillOpacity: 0.5 }} content={<StepTip />} />
            <Bar dataKey="range" maxBarSize={42} isAnimationActive={false}>
              {steps.map((step) => <Cell key={step.id} fill={colorOf(step)} data-direction={step.kind === 'total' ? 'total' : step.amount > 0 ? 'increase' : 'decrease'} />)}
              <LabelList dataKey="amount" position="top" offset={6} className={wide ? 'fill-foreground tnum font-semibold' : 'fill-foreground tnum text-micro'} formatter={(value) => typeof value === 'number' ? signedAxis(value, wide) : ''} />
            </Bar>
          </ComposedChart>
        </ChartContainer>
        {(data?.non_additive_gap ?? 0) !== 0 && <p className="text-caption text-muted-foreground">중앙값은 카테고리마다 따로 구해서, 더한 값이 위의 전체 차이와 다릅니다.</p>}
        <DataTable collapsed label="카테고리별 차이" headers={['카테고리', '차이', '여기까지 더한 값']} rows={steps.map((step) => ({ key: step.id, cells: [step.label, signedWon(step.amount), signedWon(step.end)] }))} />
      </>}
    </Panel>
  </Section>
}
