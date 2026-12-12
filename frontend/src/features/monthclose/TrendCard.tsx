import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis, type BarRectangleItem } from 'recharts'
import { Badge } from '../../components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '../../components/ui/chart'
import { Switch } from '../../components/ui/switch'
import { formatMonthAxis, formatNetWon, formatSignedWon, formatWon } from '../../ds/format'
import { cn } from '../../lib/utils'
import type { MonthlyFlowMonth } from '../../types/metrics'
import type { ReadPeriodState } from '../../types/readSurface'
import { MonthCoverageLabel } from '../analysis/MonthCoverageLabel'
import { lastMonths } from '../analysis/periods'
import { sharePct } from '../analysis/text'

interface TrendCardProps {
  items: MonthlyFlowMonth[]
  coveragePeriods?: ReadPeriodState[]
  coverageError?: unknown
  endPeriod: string
  firstPeriod: string | null
  selectedPeriod: string | null
  onSelect: (period: string) => void
}

/** 자료 없는 달도 같은 x축에 남겨 두되, 금액을 0원으로 채우지 않는다. */
export function TrendCard({ items, coveragePeriods, coverageError, endPeriod, firstPeriod, selectedPeriod, onSelect }: TrendCardProps) {
  const [cashflow, setCashflow] = useState(false)
  const [includeOneOff, setIncludeOneOff] = useState(false)
  const outflowLabel = includeOneOff ? '총지급' : '경상 지급'
  const residualLabel = includeOneOff ? '실제 잔여' : '경상 잔여'
  const chartConfig = {
    income: { label: '수입', color: 'var(--ds-income-fg)' },
    outflow: { label: outflowLabel, color: 'var(--ds-expense-fg)' },
    residual: { label: residualLabel, color: 'var(--ds-accent-fg)' },
  } satisfies ChartConfig
  const coverageByPeriod = new Map(coveragePeriods?.map((item) => [item.period, item]))
  const periods = lastMonths(endPeriod, 12)
  const byPeriod = new Map(items.map((item) => [item.period, item]))
  const chartData = periods.map((period) => {
    const item = byPeriod.get(period)
    if (!item) return { period, income: null, outflow: null, residual: null, rate: null }

    const income = item.income_total
    const outflow = includeOneOff ? item.total_outflow : item.ongoing_outflow
    const residual = includeOneOff ? item.residual : income - outflow
    const rate = includeOneOff
      ? item.residual_rate
      : income > 0 && item.month_status === 'closed' ? Number((residual / income).toFixed(4)) : null
    return { period, item, income, outflow, residual, rate }
  })

  function chooseBar({ originalDataIndex }: BarRectangleItem) {
    const period = chartData[originalDataIndex]?.period
    if (period && byPeriod.get(period)?.month_status === 'closed') onSelect(period)
  }

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1"><CardTitle>최근 12개월 현금 흐름</CardTitle><InfoTooltip label="최근 12개월 현금 흐름" content="마감월만 표시합니다. 막대를 누르거나 표에서 달을 선택하세요." /></div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs"><Switch checked={cashflow} onCheckedChange={setCashflow} /> 수입·지급 보기</label>
            <label className="flex items-center gap-1.5 text-xs"><Switch checked={includeOneOff} onCheckedChange={setIncludeOneOff} /> 일회성 포함</label>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {coverageError ? <p role="note" className="text-xs text-warn">달별 자료 범위를 불러오지 못했습니다.</p> : null}
        {chartData.some((row) => row.residual !== null) ? (
          <ChartContainer config={chartConfig} className="h-52 lg:flex-auto">
            <BarChart data={chartData} accessibilityLayer={false} margin={{ right: 8, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--ds-border-subtle)" />
              <XAxis dataKey="period" minTickGap={13} tickLine={false} tickFormatter={formatMonthAxis} />
              <YAxis width={48} tickLine={false} tickFormatter={(value: number) => `${value / 10000}만`} />
              {selectedPeriod && <ReferenceLine pointerEvents="none" x={selectedPeriod} stroke="var(--ds-text-muted)" strokeDasharray="3 3" />}
              <ReferenceLine y={0} stroke="var(--ds-text-muted)" />
              <ChartTooltip filterNull={false} content={<ChartTooltipContent formatValue={(amount) => formatSignedWon(amount)} />} />
              {cashflow ? <>
                <Bar dataKey="income" fill="var(--color-income)" className="cursor-pointer" onClick={chooseBar} isAnimationActive={false} maxBarSize={24} />
                <Bar dataKey="outflow" fill="var(--color-outflow)" className="cursor-pointer" onClick={chooseBar} isAnimationActive={false} maxBarSize={24} />
              </> : <Bar dataKey="residual" fill="var(--color-residual)" className="cursor-pointer" onClick={chooseBar} isAnimationActive={false} maxBarSize={28} />}
            </BarChart>
          </ChartContainer>
        ) : <p className="py-5 text-sm text-muted-foreground">마감월 자료 없음</p>}
        <div className="mt-2 text-xs text-muted-foreground">
          <p>{cashflow ? `수입(왼쪽) · ${outflowLabel}(오른쪽)` : `${residualLabel} (수입 − ${outflowLabel})`} · 빈 달은 자료 없음</p>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium text-transfer">12개월 표로 보기 · 마감월 선택</summary>
          <p className="mt-2 text-xs text-muted-foreground">달 전체 범위도 수집 완전성을 뜻하지 않습니다. 거래 기록 없는 달은 추정이며 확인되지 않았습니다.</p>
          <div className="mt-2 overflow-auto lg:max-h-80">
            <table className="w-full min-w-[32rem] text-left text-xs" aria-label="최근 12개월 월 흐름">
              <thead className="text-muted-foreground">
                <tr>
                  <th scope="col" className="py-1.5 pr-2">달</th>
                  <th scope="col" className="py-1.5 pr-2 text-right">수입</th>
                  <th scope="col" className="py-1.5 pr-2 text-right">{outflowLabel}</th>
                  <th scope="col" className="py-1.5 pr-2 text-right">일회성</th>
                  <th scope="col" className="py-1.5 pr-2 text-right">{residualLabel}</th>
                  <th scope="col" className="py-1.5 pr-2 text-right">{residualLabel}율</th>
                  <th scope="col" className="py-1.5 text-right">미정 비중</th>
                </tr>
              </thead>
              <tbody className="tnum divide-y divide-border-subtle">
                {[...chartData].reverse().map(({ period, item, income, outflow, residual, rate }) => {
                  const selected = period === selectedPeriod
                  return (
                    <tr key={period} className={cn(selected && 'bg-bg-selected')}>
                      <th scope="row" className="py-1.5 pr-2 font-normal">
                        {item?.month_status === 'closed' ? (
                          <button type="button" onClick={() => onSelect(period)} aria-pressed={selected}
                            className="rounded px-1 py-0.5 text-transfer hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                            {period}{selected && <Badge variant="accent" className="ml-1">선택됨</Badge>}
                          </button>
                        ) : <span>{period}</span>}
                        <MonthCoverageLabel month={coverageByPeriod.get(period)} />
                      </th>
                      {item ? <>
                        <td className="py-1.5 pr-2 text-right">{formatWon(income)}</td>
                        <td className="py-1.5 pr-2 text-right">{formatNetWon(outflow)}</td>
                        <td className="py-1.5 pr-2 text-right">{formatNetWon(item.one_off_total)}</td>
                        <td className="py-1.5 pr-2 text-right">{formatSignedWon(residual)}</td>
                        <td className="py-1.5 pr-2 text-right">{sharePct(rate)}</td>
                        <td className="py-1.5 text-right">{sharePct(item.adjustability_undecided_share)}</td>
                      </> : (
                        <td colSpan={6} className="py-1.5 text-right text-muted-foreground">
                          자료 없음{firstPeriod == null || period < firstPeriod ? ' · 가져오기 전' : ''}
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </details>
      </CardContent>
    </Card>
  )
}
