import { useState } from 'react'
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from 'recharts'
import { TitledCard } from '../../components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '../../components/ui/chart'
import { useMonthlyFlow } from '../../hooks/useMetrics'
import { formatKRWCompact } from '../../lib/utils'
import { formatPeriodKo, lastMonths } from '../analysis/periods'
import { DataTable, QueryMessage, TogglePair } from './AnalysisPrimitives'
import { percent, signedWon, won, type AnalysisBasis } from './analysisModel'

const chartConfig = {
  income: { label: '수입', color: 'var(--ds-chart-2)' },
  outflow: { label: '총지급', color: 'var(--ds-chart-expense)' },
  residual: { label: '잔여 (흑자 + / 적자 −)', color: 'var(--ds-chart-income)' },
  rate: { label: '잔여율', color: 'var(--ds-chart-11)' },
} satisfies ChartConfig

export function MonthlyFlowView({ closedPeriod, basis }: { closedPeriod: string; basis: AnalysisBasis }) {
  const [mode, setMode] = useState<'residual' | 'outflow'>('residual')
  const periods = lastMonths(closedPeriod, 12)
  const query = useMonthlyFlow({ start_period: periods[0], end_period: closedPeriod })
  const observed = new Map(query.data?.items.filter((item) => item.month_status === 'closed').map((item) => [item.period, item]))
  const points = periods.map((period) => {
    const month = observed.get(period)
    return { period, observed: !!month, income: month?.income_total ?? null, outflow: month?.total_outflow ?? null, residual: month?.residual ?? null, rate: month?.residual_rate ?? null }
  })
  const lastSix = points.slice(-6).filter((point) => point.residual != null)
  const total = lastSix.reduce((sum, point) => sum + (point.residual ?? 0), 0)

  if (query.isLoading || query.error) return <QueryMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />

  return <div className="grid min-w-0 gap-4">
    <TitledCard title={`최근 6개월 누적 잔여 (관측 ${lastSix.length}개월)`} description="마감월 관측값만 더합니다. 자료가 없는 달을 0원으로 세지 않습니다.">
      <p className="text-2xl font-semibold tabular-nums">{lastSix.length ? signedWon(total) : '자료 없음'}</p>
    </TitledCard>
    <TitledCard title="최근 12개 마감월" description="잔여는 항상 수입 − 총지급입니다.">
      {(basis.one_off !== 'include' || basis.spend_scope !== 'total') && <p role="note" className="mb-3 text-sm text-muted-foreground">선택한 일회성·생활지출 범위는 이 월 흐름과 공식 잔여 금액에는 적용하지 않습니다.</p>}
      <TogglePair label="월 흐름 지표" value={mode} onChange={setMode} options={ [['residual', '수입 vs 잔여'], ['outflow', '수입 vs 지출']] } />
      <ChartContainer config={chartConfig}>
        <ComposedChart data={points} accessibilityLayer={false} margin={{ right: 4, left: 0 }}>
          <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
          <XAxis dataKey="period" tickFormatter={(value: string) => `${Number(value.slice(5))}월`} minTickGap={12} tickLine={false} />
          <YAxis yAxisId="won" width={42} tickFormatter={formatKRWCompactWithSign} tickLine={false} />
          {mode === 'residual' && <YAxis yAxisId="rate" orientation="right" width={42} tickFormatter={percent} tickLine={false} />}
          <ReferenceLine yAxisId="won" y={0} stroke="var(--ds-chart-axis)" />
          <Bar yAxisId="won" dataKey="income" fill="var(--color-income)" isAnimationActive={false} />
          {mode === 'residual' ? <Bar yAxisId="won" dataKey="residual" fill="var(--color-residual)" isAnimationActive={false}>
            {points.map((point) => <Cell key={point.period} fill={(point.residual ?? 0) < 0 ? 'var(--ds-chart-expense)' : 'var(--color-residual)'} />)}
          </Bar> : <Bar yAxisId="won" dataKey="outflow" fill="var(--color-outflow)" isAnimationActive={false} />}
          {mode === 'residual' && <Line yAxisId="rate" type="linear" dataKey="rate" stroke="var(--color-rate)" strokeWidth={2} isAnimationActive={false} />}
          <ChartTooltip filterNull={false} content={<ChartTooltipContent formatValue={(value, key) => key === 'rate' ? percent(value) : won(value)} />} />
          <ChartLegend content={<ChartLegendContent keys={mode === 'residual' ? ['income', 'residual', 'rate'] : ['income', 'outflow']} />} />
        </ComposedChart>
      </ChartContainer>
      {points.some((point) => !point.observed) && <p className="mt-2 text-xs text-muted-foreground">자료 없음 · {points.filter((point) => !point.observed).map((point) => formatPeriodKo(point.period)).join(', ')}</p>}
      <DataTable collapsed label="월 흐름 값" headers={['월', '수입', '총지급', '잔여', '잔여율']} rows={points.map((point) => ({ key: point.period, cells: [formatPeriodKo(point.period), won(point.income), point.observed ? won(point.outflow) : '—', point.residual == null ? '—' : signedWon(point.residual), percent(point.rate)] }))} />
    </TitledCard>
  </div>
}

function formatKRWCompactWithSign(value: number) {
  return `${value < 0 ? '−' : ''}${formatKRWCompact(value)}`
}
