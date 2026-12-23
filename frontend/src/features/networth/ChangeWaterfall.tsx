import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { formatSignedWon } from '../../ds/format'
import { axisWon, niceTicks } from '../../ds/ticks'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import type { ReconciliationItems } from '../../types/netWorth'
import { Gap } from '../../ds/layout'

interface Step { id: string; label: string; short: string; amount: number | null; start: number; end: number; color: string; range: [number, number] | null }

const UP = 'var(--ds-chart-income)'
const DOWN = 'var(--ds-chart-expense)'

function steps(items: ReconciliationItems): Step[] {
  let sum = 0
  const parts: Array<[string, string, string, number | null]> = [
    ['residual', '남은 돈 (들어온 돈 − 나간 돈)', '남은 돈', items.residual],
    ['loans', '대출 잔액 감소', '대출 감소', items.loan_balance_decrease],
    ['investments', items.investment_valuation_change_provisional ? '투자 평가 변동 (잠정)' : '투자 평가 변동', '투자 평가', items.investment_valuation_change],
    ['unexplained', '설명되지 않는 차이', '설명 안 됨', items.unexplained_difference],
  ]
  const result = parts.map(([id, label, short, amount]): Step => {
    const start = sum
    sum += amount ?? 0
    return { id, label, short, amount, start, end: sum, color: id === 'unexplained' ? 'var(--ds-chart-in)' : (amount ?? 0) >= 0 ? UP : DOWN, range: amount == null ? null : [Math.min(start, sum), Math.max(start, sum)] }
  })
  const total = items.net_worth_change
  return [...result, { id: 'total', label: '순자산 변동', short: '순자산 변동', amount: total, start: 0, end: total, color: 'var(--ds-chart-1)', range: [Math.min(0, total), Math.max(0, total)] }]
}

function StepTip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: Step }> }) {
  const step = payload?.[0]?.payload
  if (!active || !step) return null
  return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background"><p className="font-semibold">{step.label}</p><p>{step.amount == null ? '계산 보류' : formatSignedWon(step.amount)}</p></div>
}

/** 순자산 변동을 이루는 네 항목을 이어 붙인다. 보류된 항목은 막대를 그리지 않고 글로 적는다. */
export function ChangeWaterfall({ items }: { items: ReconciliationItems }) {
  const wide = useMediaQuery('(min-width: 560px)', true)
  const data = steps(items)
  const ends = data.map((step) => step.end)
  const ticks = niceTicks(Math.min(0, ...ends), Math.max(0, ...ends), 3)
  const withheld = data.filter((step) => step.amount == null)
  const label = (value: number) => `${value > 0 ? '+' : ''}${axisWon(Math.abs(value) >= 10_000 ? Math.round(value / 10_000) * 10_000 : value)}`
  return <>
    <p className="sr-only">{data.map((step) => `${step.label} ${step.amount == null ? '계산 보류' : formatSignedWon(step.amount)}`).join(', ')}</p>
    <ChartContainer config={{}} className="h-72 lg:h-80">
      <ComposedChart data={data} accessibilityLayer={false} margin={{ top: 22, right: 0, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
        <XAxis dataKey="short" interval={0} axisLine={false} tickLine={false} tick={{ fontSize: wide ? 12 : 10.5 }} />
        <YAxis width={wide ? 56 : 0} hide={!wide} ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} axisLine={false} tickLine={false} tickFormatter={axisWon} />
        <ReferenceLine y={0} stroke="var(--ds-chart-axis)" strokeOpacity={0.5} />
        {data.slice(0, -1).map((step, index) => step.amount != null && data[index + 1].amount != null && (data[index + 1].id !== 'total' || withheld.length === 0)
          ? <ReferenceLine key={step.id} stroke="var(--ds-chart-axis)" strokeOpacity={0.6} strokeDasharray="3 3" segment={[{ x: step.short, y: step.end }, { x: data[index + 1].short, y: step.end }]} /> : null)}
        {withheld.map((step) => <ReferenceLine key={step.id} x={step.short} stroke="none" label={{ value: '보류', position: 'insideBottom', className: 'fill-warn font-semibold' }} />)}
        <ChartTooltip cursor={{ fill: 'var(--ds-chart-grid)', fillOpacity: 0.5 }} filterNull={false} content={<StepTip />} />
        <Bar dataKey="range" maxBarSize={54} minPointSize={3} isAnimationActive={false}>
          {data.map((step) => <Cell key={step.id} fill={step.color} />)}
          <LabelList dataKey="amount" position="top" offset={7} className={wide ? 'fill-foreground tnum font-semibold' : 'fill-foreground tnum text-micro font-semibold'} formatter={(value) => typeof value === 'number' ? label(value) : ''} />
        </Bar>
      </ComposedChart>
    </ChartContainer>
    {withheld.length > 0 && <p className="text-caption text-warn">! {withheld.map((step) => step.label).join(', ')}<Gap />계산을 보류해 막대를 그리지 않았습니다.</p>}
  </>
}
