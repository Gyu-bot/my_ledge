import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceArea, ReferenceLine, XAxis, YAxis } from 'recharts'
import { Badge } from '../../ds/Badge'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { formatNetWon, formatSignedWon, formatWon } from '../../ds/format'
import { Panel, Section } from '../../ds/layout'
import { axisWon } from '../../ds/ticks'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { cn } from '../../lib/utils'
import type { MonthlyFlowMonth } from '../../types/metrics'
import type { ReadPeriodState } from '../../types/readSurface'
import { MonthCoverageLabel } from '../analysis/MonthCoverageLabel'
import { formatPeriodKo, lastMonths } from '../analysis/periods'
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

const ONE_OFF = [{ value: 'in', label: '일회성 포함' }, { value: 'out', label: '제외' }] as const
const VIEWS = [{ value: 'chart', label: '그래프' }, { value: 'table', label: '표' }] as const
const LEGEND = [
  ['var(--ds-chart-in)', '들어온 돈'], ['var(--ds-chart-out)', '나간 돈'], ['var(--ds-flow-residual)', '남은 돈'], ['var(--ds-warn-fg)', '더 쓴 달 (선 아래)'],
] as const

interface TrendRow { period: string; item?: MonthlyFlowMonth; income: number | null; outflow: number | null; residual: number | null; rate: number | null }

function TrendTip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: TrendRow }> }) {
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  return (
    <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background">
      <p className="font-semibold">{formatPeriodKo(row.period)}</p>
      {row.income == null || row.outflow == null || row.residual == null ? <p>자료 없음</p> : <>
        <p>들어온 돈 {formatWon(row.income)}</p><p>나간 돈 {formatNetWon(row.outflow)}</p><p>남은 돈 {formatSignedWon(row.residual)}</p>
      </>}
    </div>
  )
}

/** 자료 없는 달도 같은 x축에 남겨 두되, 금액을 0원으로 채우지 않는다. */
export function TrendCard({ items, coveragePeriods, coverageError, endPeriod, firstPeriod, selectedPeriod, onSelect }: TrendCardProps) {
  const [oneOff, setOneOff] = useState<'in' | 'out'>('in')
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const wide = useMediaQuery('(min-width: 560px)', true)
  const includeOneOff = oneOff === 'in'
  const coverageByPeriod = new Map(coveragePeriods?.map((item) => [item.period, item]))
  const byPeriod = new Map(items.map((item) => [item.period, item]))
  const rows: TrendRow[] = lastMonths(endPeriod, 12).map((period) => {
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
  const recorded = rows.filter((row) => row.residual != null)
  const shortMonths = recorded.filter((row) => (row.residual ?? 0) < 0).length

  function choose(state: { activeLabel?: string | number }) {
    const period = state.activeLabel == null ? null : String(state.activeLabel)
    if (period && byPeriod.get(period)?.month_status === 'closed') onSelect(period)
  }
  const month = (period: string) => `${Number(period.slice(5))}${wide ? '월' : ''}`
  const yWidth = wide ? 52 : 0
  const highlight = selectedPeriod && byPeriod.has(selectedPeriod)
    ? <ReferenceArea x1={selectedPeriod} x2={selectedPeriod} fill="var(--ds-accent-bg)" fillOpacity={1} radius={6} /> : null

  return (
    <Section title="지난 12개월" description="달을 누르면 위 흐름이 그 달로 바뀝니다. 빈 달은 자료가 없는 달입니다.">
      <Panel className="grid gap-3.5 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
          <ul aria-label="막대 색 설명" className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
            {LEGEND.map(([color, label]) => <li key={label} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: color }} />{label}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            <SegmentedControl ariaLabel="일회성 지출" options={ONE_OFF} value={oneOff} onChange={setOneOff} />
            <SegmentedControl ariaLabel="추이 보기 방식" options={VIEWS} value={view} onChange={setView} />
          </div>
        </div>
        {coverageError ? <p role="note" className="text-caption text-warn">달별 자료 범위를 불러오지 못했습니다.</p> : null}
        {recorded.length === 0 ? <p className="py-5 text-label text-muted-foreground">마감월 자료 없음</p> : view === 'chart' ? (
          <div>
            <p className="sr-only">최근 12개월 중 기록이 있는 달 {recorded.length}개월, 들어온 돈보다 더 쓴 달 {shortMonths}개월. 달마다의 금액은 표에 있습니다.</p>
            <ChartContainer config={{}} className="h-52">
              <BarChart data={rows} accessibilityLayer={false} syncId="home-trend" margin={{ top: 6, right: 0, bottom: 0, left: 0 }} barGap={2} barCategoryGap="28%" className="cursor-pointer" onClick={choose}>
                {highlight}
                <CartesianGrid vertical={false} stroke="var(--ds-chart-grid)" />
                <XAxis dataKey="period" hide />
                <YAxis width={yWidth} hide={!wide} tickCount={4} axisLine={false} tickLine={false} tickFormatter={axisWon} />
                <ChartTooltip cursor={false} filterNull={false} content={<TrendTip />} />
                <Bar dataKey="income" fill="var(--ds-chart-in)" radius={[3, 3, 0, 0]} maxBarSize={15} isAnimationActive={false} />
                <Bar dataKey="outflow" fill="var(--ds-chart-out)" radius={[3, 3, 0, 0]} maxBarSize={15} isAnimationActive={false} />
              </BarChart>
            </ChartContainer>
            <ChartContainer config={{}} className="h-24">
              <BarChart data={rows} accessibilityLayer={false} syncId="home-trend" margin={{ top: 8, right: 0, bottom: 0, left: 0 }} className="cursor-pointer" onClick={choose}>
                {highlight}
                <XAxis dataKey="period" interval={0} axisLine={false} tickLine={false} tickFormatter={month} />
                <YAxis width={yWidth} hide={!wide} ticks={[0]} axisLine={false} tickLine={false} tickFormatter={() => '남은 돈'} />
                <ReferenceLine y={0} stroke="var(--ds-chart-axis)" strokeOpacity={0.5} />
                <ChartTooltip cursor={false} content={() => null} />
                <Bar dataKey="residual" radius={2} maxBarSize={22} isAnimationActive={false}>
                  {rows.map((row) => <Cell key={row.period} fill={(row.residual ?? 0) < 0 ? 'var(--ds-warn-fg)' : 'var(--ds-flow-residual)'} />)}
                </Bar>
              </BarChart>
            </ChartContainer>
          </div>
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left text-label" aria-label="최근 12개월 월 흐름">
                <thead className="text-caption text-muted-foreground">
                  <tr className="border-b border-ui-border">
                    <th scope="col" className="py-2 pr-3 font-normal">달</th>
                    {['들어온 돈', includeOneOff ? '나간 돈' : '나간 돈 (일회성 제외)', '일회성', '남은 돈', '남은 비율', '미정 비중'].map((head) => <th key={head} scope="col" className="py-2 pl-3 text-right font-normal">{head}</th>)}
                  </tr>
                </thead>
                <tbody className="tnum">
                  {[...rows].reverse().map(({ period, item, income, outflow, residual, rate }) => {
                    const selected = period === selectedPeriod
                    return (
                      <tr key={period} className={cn('border-b border-ui-border last:border-b-0', selected && 'bg-bg-selected')}>
                        <th scope="row" className="py-2 pr-3 font-normal">
                          {item?.month_status === 'closed' ? (
                            <button type="button" onClick={() => onSelect(period)} aria-pressed={selected} aria-label={period}
                              className="rounded-sm px-1 py-0.5 font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{formatPeriodKo(period)}</button>
                          ) : <span className="px-1">{formatPeriodKo(period)}</span>}
                          {selected ? <Badge variant="accent" className="ml-1">선택됨</Badge> : null}
                          <MonthCoverageLabel month={coverageByPeriod.get(period)} />
                        </th>
                        {item && income != null && outflow != null && residual != null ? <>
                          <td className="py-2 pl-3 text-right">{formatWon(income)}</td>
                          <td className="py-2 pl-3 text-right">{formatNetWon(outflow)}</td>
                          <td className="py-2 pl-3 text-right text-muted-foreground">{formatNetWon(item.one_off_total)}</td>
                          <td className="py-2 pl-3 text-right font-semibold">{formatSignedWon(residual)}</td>
                          <td className="py-2 pl-3 text-right">{sharePct(rate)}</td>
                          <td className="py-2 pl-3 text-right text-muted-foreground">{sharePct(item.adjustability_undecided_share)}</td>
                        </> : (
                          <td colSpan={6} className="py-2 pl-3 text-right text-muted-foreground">
                            자료 없음{firstPeriod == null || period < firstPeriod ? ' · 가져오기 전' : ''}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-caption text-muted-foreground">달 전체 범위도 수집 완전성을 뜻하지 않습니다. 거래 기록 없는 달은 추정이며 확인되지 않았습니다.</p>
          </div>
        )}
      </Panel>
    </Section>
  )
}
