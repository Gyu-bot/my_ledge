import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { formatSignedWon } from '../../ds/format'
import { Panel, Section } from '../../ds/layout'
import { axisWon, niceTicks } from '../../ds/ticks'
import { useDailyFlow, useMonthProjection, useProjectionAccuracy } from '../../hooks/useMetrics'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import type { MonthlyFlowMonth } from '../../types/metrics'
import type { DailyFlowItem } from '../../types/readSurface'
import type { FlowMeasureKey } from '../analysis/flowMeasures'
import { formatDateKo, periodDateRange } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { FlowTable } from './FlowTable'
import { ForecastBreakdown } from './ForecastBreakdown'

interface DayRow { day: number; observed: number | null; estimate: number | null }

function dayRows(items: DailyFlowItem[], through: number, lastDay: number, estimate: number | null): DayRow[] {
  const byDay = new Map(items.map((item) => [Number(item.date.slice(8)), item.cumulative_net]))
  let running = 0
  return Array.from({ length: lastDay }, (_, index) => {
    const day = index + 1
    if (day <= through) running = byDay.get(day) ?? running
    return {
      day,
      observed: day <= through ? running : null,
      estimate: estimate == null ? null : day === through ? running : day === lastDay && day > through ? estimate : null,
    }
  })
}

function DayTip({ active, payload, month }: { active?: boolean; payload?: ReadonlyArray<{ payload?: DayRow }>; month: number }) {
  const row = payload?.[0]?.payload
  if (!active || !row || (row.observed == null && row.estimate == null)) return null
  return (
    <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background">
      <p className="font-semibold">{month}월 {row.day}일까지</p>
      <p>{row.observed != null ? `들어온 돈 − 나간 돈 ${formatSignedWon(row.observed)}` : `월말 추정 ${formatSignedWon(row.estimate ?? 0)}`}</p>
    </div>
  )
}

function CumulativeChart({ rows, through, month, error }: { rows: DayRow[]; through: number; month: number; error: number | null }) {
  const wide = useMediaQuery('(min-width: 560px)', true)
  const lastDay = rows.length
  const current = rows[through - 1]?.observed ?? 0
  const end = rows[lastDay - 1]?.estimate ?? null
  const spread = end == null || error == null ? 0 : error
  const values = rows.flatMap((row) => [row.observed, row.estimate]).filter((value): value is number => value != null)
  if (end != null) values.push(end - spread, end + spread)
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4)
  const right = end == null ? 16 : wide ? 104 : 88
  return (
    <ChartContainer config={{}} className="h-64 lg:h-80">
      <ComposedChart data={rows} accessibilityLayer={false} margin={{ top: 12, right, bottom: 0, left: wide ? 0 : 14 }}>
        <CartesianGrid vertical={false} stroke="var(--ds-chart-grid)" />
        <XAxis dataKey="day" type="number" domain={[1, lastDay]} ticks={[1, 5, 10, 15, 20, 25, lastDay]} interval={0} axisLine={false} tickLine={false} tickFormatter={(day: number) => (day === 1 ? '1일' : String(day))} />
        <YAxis width={wide ? 52 : 0} hide={!wide} padding={current < 0 ? { bottom: 26 } : { top: 20 }} domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} axisLine={false} tickLine={false} tickFormatter={axisWon} />
        <ReferenceLine y={0} stroke="var(--ds-chart-axis)" strokeOpacity={0.5} />
        <ChartTooltip cursor={{ stroke: 'var(--ds-chart-axis)', strokeOpacity: 0.35 }} content={<DayTip month={month} />} />
        <Area dataKey="observed" type="linear" stroke="var(--ds-chart-net)" strokeWidth={2} fill="var(--ds-chart-net)" fillOpacity={0.1} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
        <Line dataKey="estimate" type="linear" connectNulls stroke="var(--ds-estimate-fg)" strokeWidth={2} strokeDasharray="3 6" strokeLinecap="round" dot={false} activeDot={false} isAnimationActive={false} />
        {end != null && spread > 0 ? <ReferenceLine segment={[{ x: lastDay, y: end - spread }, { x: lastDay, y: end + spread }]} stroke="var(--ds-estimate-fg)" strokeOpacity={0.28} strokeWidth={8} strokeLinecap="round" /> : null}
        <ReferenceDot x={through} y={current} r={5} fill="var(--ds-chart-net)" stroke="var(--ds-bg-surface)" strokeWidth={2}
          label={{ value: `${through}일까지 ${current > 0 ? '+' : ''}${axisWon(current)}`, position: current < 0 ? 'bottom' : 'top', className: 'tnum fill-foreground text-caption font-semibold', offset: 10 }} />
        {end != null ? <ReferenceDot x={lastDay} y={end} r={5} fill="var(--ds-bg-surface)" stroke="var(--ds-estimate-fg)" strokeWidth={2.5}
          label={{ position: 'right', offset: 8, value: `추정 ${end > 0 ? '+' : ''}${axisWon(end)}`, className: 'tnum fill-estimate text-caption font-semibold' }} /> : null}
      </ComposedChart>
    </ChartContainer>
  )
}

/** 진행월: 날짜마다 쌓인 관측과 월말 추정. 비율과 지난달 전체 대비 증감은 내지 않는다. */
export function MonthToDate({ period, month, asOf, open, onToggle, onCollapse, drilldown }: {
  period: string | null
  month: MonthlyFlowMonth | null
  asOf: string | null | undefined
  open: FlowMeasureKey | null
  onToggle: (measure: FlowMeasureKey) => void
  onCollapse: () => void
  drilldown: ReactNode
}) {
  const daily = useDailyFlow(period)
  const projection = useMonthProjection()
  const accuracy = useProjectionAccuracy()
  const [lines, setLines] = useState(false)
  if (!period) {
    return (
      <Section title="진행 중인 달" description="월말 추정은 진행 중인 달에만 냅니다.">
        <Panel className="p-5"><EmptyState message="진행 중인 달이 없습니다. 마지막 거래가 그 달 말일이면 모든 달이 마감월입니다." /></Panel>
      </Section>
    )
  }
  const forecast = !projection.error && projection.data?.data?.period === period ? projection.data.data : null
  const estimate = forecast?.projected_month_end_net ?? null
  const band = accuracy.data?.bands.find((item) => item.band === accuracy.data?.current_band)
  const lastDay = Number(periodDateRange(period).end_date.slice(8))
  const recordedThrough = daily.data?.data.recorded_through ?? asOf
  const through = recordedThrough?.startsWith(period) ? Number(recordedThrough.slice(8)) : 0
  const rows = dayRows(daily.data?.data.items ?? [], through, lastDay, estimate)
  const number = Number(period.slice(5))

  return (
    <Section
      title={`${number}월, 지금까지`}
      description={`${formatDateKo(asOf)}까지 기록했습니다.`}
      help="들어온 돈에서 나간 돈을 뺀 누적과 월말 추정입니다. 계좌 잔액이 아닙니다."
      action={<Link to="/settings/income" className="text-label font-medium text-accent hover:underline">수입 예상 설정</Link>}
    >
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] [&>*]:min-w-0">
        <Panel className="self-start p-4 md:p-5">
          {daily.isLoading ? <ListSkeleton rows={5} />
            : daily.error ? <ErrorState message={`날짜별 누적: ${loadErrorMessage(daily.error)}`} onRetry={() => void daily.refetch()} />
              : through === 0 ? <p className="text-label text-muted-foreground">이 달에 기록한 거래가 없습니다.</p> : <>
                <p className="sr-only">{number}월 {through}일까지 들어온 돈에서 나간 돈을 빼면 {formatSignedWon(rows[through - 1].observed ?? 0)}입니다.{estimate != null ? ` 월말 추정은 ${formatSignedWon(estimate)}입니다.` : ''}</p>
                <CumulativeChart rows={rows} through={through} month={number} error={band?.net_median_absolute_error ?? null} />
              </>}
          {month ? (
            <div className="mt-3 border-t border-ui-border pt-1">
              <button type="button" aria-expanded={lines} aria-controls="home-progress-lines" className="flex w-full items-center justify-between gap-3 rounded-md py-2 text-left text-label font-medium hover:text-accent"
                onClick={() => { if (lines) onCollapse(); setLines(!lines) }}>
                <span className="flex flex-wrap items-center gap-x-2">기록 누적을 줄마다 보기 <span className="tnum font-normal text-muted-foreground">{formatSignedWon(month.residual)}</span></span>
                {lines ? <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" /> : <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />}
              </button>
              <div id="home-progress-lines" hidden={!lines}>
                {lines ? <FlowTable month={month} variant="compact" caption={`${month.period} 기록 누적`} openMeasure={open} onToggle={onToggle} drilldown={drilldown} /> : null}
              </div>
            </div>
          ) : null}
        </Panel>
        <Panel className="self-start p-4 md:p-5">
          {projection.isLoading ? <ListSkeleton rows={6} />
            : projection.error ? <ErrorState message={`월말 추정: ${loadErrorMessage(projection.error)}`} onRetry={() => void projection.refetch()} />
              : forecast ? <ForecastBreakdown projection={forecast} />
                : <p className="text-label text-muted-foreground">이 달의 월말 추정이 없습니다. 추정은 진행월에만 냅니다.</p>}
        </Panel>
      </div>
    </Section>
  )
}
