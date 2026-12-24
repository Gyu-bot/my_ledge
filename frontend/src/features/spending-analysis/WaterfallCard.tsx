import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { Panel, Section, SwatchLegend } from '../../ds/layout'
import { ChartSkeleton } from '../../ds/Skeleton'
import { axisWon, niceTicks } from '../../ds/ticks'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { DataTable, QueryMessage } from './AnalysisPrimitives'
import { comparedMonths, countedThrough, signedWon, waterfallSteps, won, type ContributionData, type WaterfallStep } from './analysisModel'

const UP = 'var(--ds-chart-2)'
const DOWN = 'var(--ds-chart-1)'
const SUM = 'var(--ds-chart-axis)'
const colorOf = (step: WaterfallStep) => step.kind === 'total' ? SUM : step.amount > 0 ? UP : DOWN
const amountOf = (step: WaterfallStep) => step.kind === 'total' ? won(step.amount) : signedWon(step.amount)

const WITHHELD = {
  no_data: '직전 달 자료가 없어 비교하지 않습니다.',
  data_start: '직전 달은 기록이 시작되기 전이거나 달 중간부터 기록된 첫 달이라 비교하지 않습니다.',
  baseline_start_date: '직전 달이 설정한 기준 구간 시작일보다 앞서 비교하지 않습니다.',
} as const

function barLabel(step: WaterfallStep, wide: boolean) {
  const value = !wide && Math.abs(step.amount) >= 10_000 ? Math.round(step.amount / 10_000) * 10_000 : step.amount
  return `${step.kind === 'delta' && value > 0 ? '+' : ''}${axisWon(value)}`
}

function nameLines(name: string, wide: boolean): string[] {
  if (wide) return [name.length > 5 ? `${name.slice(0, 5)}…` : name]
  if (name.length <= 3) return [name]
  const [first, rest] = name.indexOf('/') > 0 && name.indexOf('/') < 3 ? [name.slice(0, name.indexOf('/')), name.slice(name.indexOf('/') + 1)] : [name.slice(0, 3), name.slice(3)]
  return [first, rest.length > 3 ? `${rest.slice(0, 2)}…` : rest]
}

function StepTip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: WaterfallStep }> }) {
  const step = payload?.[0]?.payload
  if (!active || !step) return null
  return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background"><p className="font-semibold">{step.label}</p><p>{amountOf(step)}</p></div>
}

/** 직전 달 합계에서 시작해 카테고리별 차이를 이어 붙이고 이번 달 합계로 끝난다. */
export function WaterfallCard({ data, loading, error, retry }: { data?: ContributionData; loading?: boolean; error?: unknown; retry: () => void }) {
  const wide = useMediaQuery('(min-width: 560px)', true)
  const steps = data ? waterfallSteps(data) : []
  const names = data ? comparedMonths(data.comparison) : null
  const day = data ? countedThrough(data.comparison) : null
  const withheld = data?.comparison.target_coverage === 'no_data' ? '고른 달에 기록된 거래가 없어 비교하지 않습니다.'
    : !data || data.comparison.baseline_status === 'none' ? WITHHELD[data?.comparison.baseline_unavailable_reason ?? 'no_data']
      : '차이를 더한 값이 합계와 맞지 않아 그리지 않습니다.'
  const values = steps.flatMap((step) => [step.start, step.end])
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 3)
  /** 양 끝은 달 이름이고, 진행월이면 둘째 줄에 며칠까지인지 적는다. 좁으면 긴 항목 이름을 두 줄로 나눈다. */
  const tickLines = (id: string): string[] => {
    const step = steps.find((item) => item.id === id)
    if (!step) return []
    if (id === '__synthetic_other__') return ['그 밖']
    if (step.kind === 'delta') return nameLines(step.label, wide)
    const month = step.label.split(' ')[0]
    return id === '__end__' && day != null ? [month, wide ? `${day}일까지` : `~${day}일`] : [month]
  }
  return <Section title="무엇이 달라졌나" description={steps.length && names ? <span className="tnum">{names.from}과 {names.to}</span> : undefined}
    help="직전 달 한 달 합계에서 시작해 카테고리마다 늘고 준 금액을 이어 붙이면 고른 달의 합계가 됩니다. 위의 비교 기준을 바꿔도 여기는 직전 달과 비교합니다.">
    <Panel className="flex flex-col gap-3.5 p-4 md:p-5">
      {loading ? <ChartSkeleton height={288} /> : error ? <QueryMessage error={error} retry={retry} /> : !steps.length ? (
        <p role="status" className="text-label text-muted-foreground">{withheld}</p>
      ) : <>
        <SwatchLegend label="막대 색 설명" items={[[SUM, '달 합계'], [UP, '늘어난 지출 (+)'], [DOWN, '줄어든 지출 (-)']]} />
        <ChartContainer config={{}} className="h-72">
          <ComposedChart data={steps.map((step) => ({ ...step, range: [Math.min(step.start, step.end), Math.max(step.start, step.end)], text: barLabel(step, wide) }))} accessibilityLayer={false} margin={{ top: 20, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
            <XAxis dataKey="id" interval={0} axisLine={false} tickLine={false} height={day == null && wide ? 30 : 44} tick={({ x, y, payload }: { x: number | string; y: number | string; payload: { value: string } }) => (
              <text x={x} y={y} textAnchor="middle" className="fill-muted-foreground text-micro">
                {tickLines(payload.value).map((line, index) => <tspan key={index} x={x} dy={index === 0 ? 12 : 14} className={index > 0 && payload.value === '__end__' ? 'fill-foreground font-semibold' : undefined}>{line}</tspan>)}
              </text>
            )} />
            <YAxis width={wide ? 52 : 0} hide={!wide} ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} axisLine={false} tickLine={false} tickFormatter={axisWon} />
            <ReferenceLine y={0} stroke="var(--ds-chart-axis)" strokeOpacity={0.5} />
            {steps.slice(0, -1).map((step, index) => <ReferenceLine key={step.id} stroke="var(--ds-chart-axis)" strokeOpacity={0.6} strokeDasharray="3 3" segment={[{ x: step.id, y: step.end }, { x: steps[index + 1].id, y: step.end }]} />)}
            <ChartTooltip cursor={{ fill: 'var(--ds-chart-grid)', fillOpacity: 0.5 }} content={<StepTip />} />
            <Bar dataKey="range" maxBarSize={42} minPointSize={0.01} isAnimationActive={false}>
              {steps.map((step) => <Cell key={step.id} fill={colorOf(step)} data-direction={step.kind === 'total' ? 'total' : step.amount > 0 ? 'increase' : 'decrease'} />)}
              <LabelList dataKey="text" position="top" offset={6} className={wide ? 'fill-foreground tnum font-semibold' : 'fill-foreground tnum text-micro'} />
            </Bar>
          </ComposedChart>
        </ChartContainer>
        {steps.length === 2 ? <p className="text-caption text-muted-foreground">두 달 사이에 달라진 카테고리가 없습니다.</p> : null}
        <DataTable collapsed label="카테고리별 차이" headers={['항목', '금액', '여기까지 더한 값']} rows={steps.map((step) => ({ key: step.id, cells: [step.label, amountOf(step), won(step.end)] }))} />
      </>}
    </Panel>
  </Section>
}
