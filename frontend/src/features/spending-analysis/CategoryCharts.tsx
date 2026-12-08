import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import { TitledCard } from '../../components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '../../components/ui/chart'
import { formatPeriodKo } from '../analysis/periods'
import { DataTable, SignedBars, TogglePair } from './AnalysisPrimitives'
import { categoryLabel, percent, SERIES_PALETTE, signedWon, won } from './analysisModel'

export interface CategorySeries {
  category: string
  amounts: (number | null)[]
}

const colorFor = (index: number) => SERIES_PALETTE[index % SERIES_PALETTE.length]

export function CategoryTrend({ periods, rows, observed, hasRefund }: { periods: string[]; rows: CategorySeries[]; observed: Set<string>; hasRefund: boolean }) {
  const [requestedMode, setMode] = useState<'amount' | 'share'>('amount')
  const mode = hasRefund ? 'amount' : requestedMode
  const config: ChartConfig = Object.fromEntries(rows.map((row, index) => [`c${index}`, { label: categoryLabel(row.category), color: row.category === '기타' ? 'var(--ds-chart-other)' : colorFor(index) }]))
  const points = periods.map((period, periodIndex) => {
    const values = rows.map((row) => row.amounts[periodIndex])
    const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    const negative = values.some((value) => value != null && value < 0)
    const canShare = total > 0 && !negative
    return {
      period, total, negative,
      ...Object.fromEntries(values.map((value, index) => [`c${index}`, mode === 'amount' || value == null ? value : canShare ? value / total : null])),
    }
  })
  const gaps = points.filter((point) => !observed.has(point.period))
  return <TitledCard title="6개월 카테고리 추이">
    <TogglePair label="카테고리 추이 단위" options={ [['amount', '금액'], ['share', '비중 100%']] } value={mode} onChange={setMode} disabled={hasRefund} />
    <ChartContainer config={config} className="h-72">
      <BarChart data={points} stackOffset="sign" accessibilityLayer={false} margin={{ right: 8 }}>
        <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
        <XAxis dataKey="period" tickFormatter={(period: string) => `${Number(period.slice(5))}월`} minTickGap={12} />
        <YAxis width={49} tickFormatter={(value: number) => mode === 'share' ? percent(value) : value.toLocaleString('ko-KR', { notation: 'compact' })} domain={mode === 'share' ? [0, 1] : ['auto', 'auto']} />
        <ReferenceLine y={0} stroke="var(--ds-chart-axis)" />
        {rows.map((row, index) => <Bar key={row.category} dataKey={`c${index}`} stackId="categories" fill={`var(--color-c${index})`} isAnimationActive={false} />)}
        <ChartTooltip filterNull={false} content={<ChartTooltipContent formatValue={(value) => mode === 'share' ? percent(value) : won(value)} />} />
        {rows.length > 0 && rows.length <= 11 && <ChartLegend content={<ChartLegendContent />} />}
      </BarChart>
    </ChartContainer>
    {gaps.length > 0 && <p className="text-xs text-muted-foreground">자료 없음 · {gaps.map((point) => formatPeriodKo(point.period)).join(', ')}</p>}
    {mode === 'share' && points.some((point) => observed.has(point.period) && (point.negative || point.total <= 0)) && <p className="text-xs text-muted-foreground">순환급이 있거나 합계가 0원 이하인 달의 비중은 표시하지 않습니다.</p>}
    <DataTable collapsed label="카테고리 추이 값" headers={['카테고리', ...periods.map((period) => `${Number(period.slice(5))}월`)]} rows={rows.map((row) => ({
      key: row.category,
      cells: [categoryLabel(row.category), ...row.amounts.map((amount, index) => {
        if (amount == null) return '자료 없음'
        if (mode === 'amount') return won(amount)
        return percent(points[index].negative || points[index].total <= 0 ? null : amount / points[index].total)
      })],
    }))} />
  </TitledCard>
}

export function CategoryShare({ rows, total, observed }: { rows: { category: string; amount: number }[]; total: number; observed: boolean }) {
  const hasRefund = rows.some((row) => row.amount < 0)
  const useAmount = hasRefund || total <= 0
  const ranked = [...rows].sort((a, b) => b.amount - a.amount)
  const ranks = new Map(ranked.map((row, index) => [row.category, index + 1]))
  const top = ranked.slice(0, 3)
  return <TitledCard title={useAmount ? '선택월 카테고리 순액' : '선택월 카테고리 비중'} description="순지출이 큰 순서로 보고, 이름이 ‘기타’인 카테고리는 마지막에 둡니다.">
    {!observed ? <p className="text-sm text-muted-foreground">자료 없음</p> : hasRefund ? <>
      <p role="note" className="mb-3 rounded-md bg-warn-bg p-2 text-sm text-warn">순환급(음수) 카테고리가 있어 100% 비중 대신 부호 있는 금액과 순위표를 표시합니다.</p>
      <SignedBars items={rows.map((row) => ({ id: row.category, name: categoryLabel(row.category), amount: row.amount, signed: true }))} />
      <DataTable label="선택월 순액 순위" headers={['순위', '카테고리', '순액']} rows={rows.map((row) => ({ key: row.category, cells: [ranks.get(row.category), categoryLabel(row.category), signedWon(row.amount)] }))} />
    </> : total > 0 ? <>
      <p className="mb-3 text-sm font-medium">상위 {top.length}개 집중도 {percent(top.reduce((sum, row) => sum + row.amount, 0) / total)} · {top.map((row) => categoryLabel(row.category)).join(', ')}</p>
      <ul className="space-y-2">{rows.map((row, index) => <li key={row.category}>
        <div className="flex flex-wrap justify-between gap-x-2 text-sm"><span>{categoryLabel(row.category)}</span><span className="tabular-nums">{percent(row.amount / total)} · {won(row.amount)}</span></div>
        <div className="mt-1 h-2 rounded bg-muted" aria-hidden="true"><div className="h-full rounded" style={{ width: `${row.amount / total * 100}%`, background: row.category === '기타' ? 'var(--ds-chart-other)' : colorFor(index) }} /></div>
      </li>)}</ul>
    </> : <p className="text-sm text-muted-foreground">선택월 순지출이 0원이라 비중을 표시하지 않습니다.</p>}
  </TitledCard>
}

export function CategoryDetailTrend({ periods, amounts, median }: { periods: string[]; amounts: (number | null)[]; median: number | null }) {
  const points = periods.map((period, index) => ({ period, amount: amounts[index] ?? null }))
  const config = { amount: { label: '순액', color: 'var(--ds-chart-2)' } }
  return <>
    <p className="text-sm text-muted-foreground">6개월 기준선(중앙값) · {won(median)}</p>
    <ChartContainer config={config} className="h-40">
      <LineChart data={points} accessibilityLayer={false} margin={{ right: 8, left: 8 }}>
        <XAxis dataKey="period" tickFormatter={(period: string) => `${Number(period.slice(5))}월`} minTickGap={12} />
        <YAxis width={45} tickFormatter={(value: number) => value.toLocaleString('ko-KR', { notation: 'compact' })} />
        {median != null && <ReferenceLine y={median} ifOverflow="extendDomain" stroke="var(--ds-chart-axis)" strokeDasharray="5 3" />}
        <Line type="linear" dataKey="amount" stroke="var(--color-amount)" strokeWidth={2} isAnimationActive={false} />
        <ChartTooltip filterNull={false} content={<ChartTooltipContent formatValue={won} />} />
      </LineChart>
    </ChartContainer>
    <DataTable collapsed label="선택 카테고리 추이" headers={['월', '순액']} rows={points.map((point) => ({ key: point.period, cells: [formatPeriodKo(point.period), won(point.amount)] }))} />
  </>
}
