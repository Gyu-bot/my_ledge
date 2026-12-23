import { useState } from 'react'
import { Bar, CartesianGrid, ComposedChart, LabelList, Line, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { Panel, Section } from '../../ds/layout'
import { axisWon } from '../../ds/ticks'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { formatPeriodKo } from '../analysis/periods'
import { DataTable } from './AnalysisPrimitives'
import { categoryLabel, percent, won, type CategorySeries } from './analysisModel'

const OTHER = 'var(--ds-chart-other)'
const UNIT = [{ value: 'amount', label: '금액' }, { value: 'share', label: '비중' }] as const

export function SwatchLegend({ items, label }: { items: Array<[string, string]>; label: string }) {
  return <ul aria-label={label} className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
    {items.map(([color, name]) => <li key={name} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />{name}</li>)}
  </ul>
}

interface StackPoint { period: string; observed: boolean; total: number; top: number; shareable: boolean; raw: Array<number | null>; [key: `c${number}`]: number | null }

export function CategoryTrend({ periods, rows, observed, hasRefund, colors, onSelect }: {
  periods: string[]
  rows: CategorySeries[]
  observed: Set<string>
  hasRefund: boolean
  colors: Map<string, string>
  onSelect: (category: string) => void
}) {
  const [requested, setMode] = useState<'amount' | 'share'>('amount')
  const mode = hasRefund ? 'amount' : requested
  const wide = useMediaQuery('(min-width: 560px)', true)
  const named = [...colors.keys()].flatMap((category) => rows.find((row) => row.category === category) ?? [])
  const rest = rows.filter((row) => !colors.has(row.category))
  const series = [
    ...named.map((row) => ({ name: categoryLabel(row.category), category: row.category as string | null, amounts: row.amounts, color: colors.get(row.category) ?? OTHER })),
    ...(rest.length ? [{ name: `그 밖의 ${rest.length}개`, category: null, amounts: periods.map((_, index) => rest.reduce<number | null>((sum, row) => row.amounts[index] == null ? sum : (sum ?? 0) + (row.amounts[index] ?? 0), null)), color: OTHER }] : []),
  ]
  const points = periods.map((period, at): StackPoint => {
    const raw = series.map((item) => item.amounts[at] ?? null)
    const total = raw.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    const shareable = total > 0 && rows.every((row) => (row.amounts[at] ?? 0) >= 0)
    const shown = raw.map((value) => mode === 'amount' || value == null ? value : shareable ? value / total : null)
    return {
      period, total, shareable, raw, observed: observed.has(period), top: shown.reduce<number>((sum, value) => sum + Math.max(value ?? 0, 0), 0),
      ...Object.fromEntries(shown.map((value, index) => [`c${index}`, value])),
    }
  })
  const gaps = points.filter((point) => !point.observed)

  function Tip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: StackPoint }> }) {
    const point = payload?.[0]?.payload
    if (!active || !point) return null
    return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background">
      <p className="font-semibold">{formatPeriodKo(point.period)}{point.observed ? ` ${won(point.total)}` : ''}</p>
      {!point.observed ? <p>자료 없음</p> : series.map((item, index) => point.raw[index] ? <p key={item.name}>{item.name} {won(point.raw[index])}{point.shareable ? ` · ${percent((point.raw[index] ?? 0) / point.total)}` : ''}</p> : null)}
    </div>
  }

  return <Section title="6개월 구성" description="막대 조각을 누르면 아래에서 그 카테고리가 열립니다."
    action={<SegmentedControl ariaLabel="구성 단위" options={hasRefund ? UNIT.slice(0, 1) : UNIT} value={mode} onChange={setMode} />}>
    <Panel className="flex flex-col gap-3.5 p-4 md:p-5">
      <SwatchLegend label="카테고리 색 설명" items={series.map((item) => [item.color, item.name])} />
      <ChartContainer config={{}} className="h-72">
        <ComposedChart data={points} stackOffset="sign" accessibilityLayer={false} margin={{ top: 20, right: 0, bottom: 0, left: 0 }} barCategoryGap="20%">
          <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
          <XAxis dataKey="period" interval={0} axisLine={false} tickLine={false} tickFormatter={(period: string) => `${Number(period.slice(5))}월`} />
          <YAxis width={wide ? 52 : 0} hide={!wide} tickCount={4} axisLine={false} tickLine={false} domain={mode === 'share' ? [0, 1] : ['auto', 'auto']} tickFormatter={(value: number) => mode === 'share' ? percent(value) : axisWon(value)} />
          <ReferenceLine y={0} stroke="var(--ds-chart-axis)" strokeOpacity={0.5} />
          <ChartTooltip cursor={{ fill: 'var(--ds-chart-grid)', fillOpacity: 0.5 }} filterNull={false} content={<Tip />} />
          {series.map((item, index) => <Bar key={item.name} dataKey={`c${index}`} stackId="categories" fill={item.color} stroke="var(--ds-bg-surface)" strokeWidth={1.5} radius={3} maxBarSize={58} isAnimationActive={false}
            className={item.category === null ? undefined : 'cursor-pointer'} onClick={() => { if (item.category !== null) onSelect(item.category) }} />)}
          {mode === 'amount' && <Line dataKey="top" stroke="none" dot={false} activeDot={false} isAnimationActive={false} legendType="none">
            <LabelList dataKey="total" position="top" offset={7} className="fill-muted-foreground tnum" formatter={(value) => typeof value === 'number' && value !== 0 ? axisWon(value) : ''} />
          </Line>}
        </ComposedChart>
      </ChartContainer>
      {gaps.length > 0 && <p className="text-caption text-muted-foreground">자료 없음 · {gaps.map((point) => formatPeriodKo(point.period)).join(', ')}</p>}
      {hasRefund && <p className="text-caption text-muted-foreground">돌려받은 돈이 더 많은 카테고리가 있어 비중으로는 보이지 않습니다.</p>}
      {mode === 'share' && points.some((point) => point.observed && !point.shareable) && <p className="text-caption text-muted-foreground">돌려받은 돈이 더 많은 카테고리가 있거나 합계가 0원 이하인 달은 비중을 비워 둡니다.</p>}
      <DataTable collapsed label="카테고리별 6개월 값" headers={['카테고리', ...periods.map((period) => `${Number(period.slice(5))}월`)]} rows={rows.map((row) => ({
        key: row.category,
        cells: [categoryLabel(row.category), ...row.amounts.map((amount, index) => {
          if (amount == null) return '자료 없음'
          return mode === 'amount' ? won(amount) : percent(points[index].shareable ? amount / points[index].total : null)
        })],
      }))} />
    </Panel>
  </Section>
}
