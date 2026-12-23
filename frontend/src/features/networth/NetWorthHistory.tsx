import { Area, Bar, CartesianGrid, ComposedChart, LabelList, Line, ReferenceArea, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { EM_DASH, formatNetWon, formatWonCompact } from '../../ds/format'
import { Panel, Section, SwatchLegend } from '../../ds/layout'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { ChartSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { axisWon, niceRange, niceTicks } from '../../ds/ticks'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { DataTable } from '../spending-analysis/AnalysisPrimitives'
import type { SnapshotSlot } from './netWorthSeries'
import { useViewParam } from '../../hooks/useViewParam'
import type { SnapshotPair } from './pairs'

const NET = 'var(--ds-chart-1)'
const DEBT = 'var(--ds-chart-2)'
const AXIS = 'var(--ds-chart-axis)'
const VIEW = [{ value: 'net', label: '순자산' }, { value: 'both', label: '자산과 부채' }] as const
const compact = (value: number) => `${value < 0 ? '-' : ''}${formatWonCompact(value).replace(/원$/, '')}`

function SlotTip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: SnapshotSlot }> }) {
  const slot = payload?.[0]?.payload
  if (!active || !slot) return null
  return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background">
    {slot.date ? <>
      <p className="font-semibold">{formatDateKo(slot.date)}</p>
      <p>순자산 {slot.net == null ? '자료 없음' : formatNetWon(slot.net)}</p>
      {slot.assets != null && <p>자산 {formatNetWon(slot.assets)}</p>}
      {slot.debts != null && <p>부채 {formatNetWon(Math.abs(slot.debts))}</p>}
    </> : <p>{slot.label} 스냅샷 없음</p>}
  </div>
}

/** 스냅샷이 없는 달이 이어지면 가운데 한 번만 적는다. */
function gapLabels(slots: SnapshotSlot[]): Map<string, string> {
  const labels = new Map<string, string>()
  for (let start = 0; start < slots.length; start += 1) {
    if (slots[start].date) continue
    let end = start
    while (end + 1 < slots.length && !slots[end + 1].date) end += 1
    labels.set(slots[Math.floor((start + end) / 2)].key, '없음')
    start = end
  }
  return labels
}

/** 스냅샷 순자산. 점을 누르면 그 스냅샷에서 끝나는 구간을 아래에서 풀어 본다. */
export function NetWorthHistory({ slots, loading, error, onRetry, selected, onPick }: {
  slots: SnapshotSlot[]
  loading: boolean
  error: unknown
  onRetry: () => void
  selected: SnapshotPair | null
  onPick: (pair: SnapshotPair) => void
}) {
  const [view, setView] = useViewParam('chart', ['net', 'both'] as const, 'net')
  const wide = useMediaQuery('(min-width: 560px)', true)
  const recorded = slots.filter((slot) => slot.date != null)
  const nets = recorded.flatMap((slot) => slot.net ?? [])
  const range = nets.length ? niceRange(Math.min(...nets), Math.max(...nets), 4) : [0, 1]
  const totals = slots.flatMap((slot) => [slot.assets ?? 0, slot.debts ?? 0])
  const both = niceTicks(Math.min(...totals, 0), Math.max(...totals, 0), 4)
  const gaps = gapLabels(slots)
  const last = [...slots].reverse().find((slot) => slot.net != null)
  const lit = selected && slots.some((slot) => slot.key === selected.start_date) && slots.some((slot) => slot.key === selected.end_date) ? selected : null
  const missing = slots.length - recorded.length

  function pick(key: unknown) {
    const index = recorded.findIndex((slot) => slot.key === key)
    if (index > 0) onPick({ start_date: recorded[index - 1].key, end_date: recorded[index].key })
  }
  const tick = (key: string) => {
    const label = slots.find((slot) => slot.key === key)?.label ?? ''
    return wide ? label : label.replace('월', '')
  }
  const axis = <XAxis dataKey="key" interval={slots.length > 14 || !wide ? 'preserveStartEnd' : 0} minTickGap={wide ? 12 : 4} axisLine={false} tickLine={false} tickFormatter={tick} padding={{ left: 14, right: 14 }} />
  const noSnapshot = [...gaps].map(([key, text]) => <ReferenceLine key={key} x={key} stroke="none" label={{ value: wide ? `스냅샷 ${text}` : text, position: 'insideBottom', className: 'fill-muted-foreground text-micro' }} />)

  return (
    <Section title="순자산 기록"
      help="점을 누르면 직전 스냅샷과의 변화를 아래에서 보여 줍니다. 스냅샷이 없는 달은 앞뒤 값으로 잇지 않고 비워 둡니다."
      action={<SegmentedControl ariaLabel="그래프 종류" options={VIEW} value={view} onChange={setView} />}>
      <Panel className="grid gap-3.5 p-4 md:p-5">
        {loading ? <ChartSkeleton height={280} /> : error ? <ErrorState message={loadErrorMessage(error)} onRetry={onRetry} />
          : recorded.length === 0 ? <EmptyState message="스냅샷 데이터가 없습니다" actionLabel="가져오기" actionTo="/records/import" /> : <>
            <p className="sr-only">스냅샷 {recorded.length}개{missing > 0 ? `, 스냅샷이 없는 달 ${missing}개` : ''}. {last?.date ? `최근 ${formatDateKo(last.date)} 순자산 ${formatNetWon(last.net ?? 0)}.` : ''} 날짜마다의 금액은 아래 표에 있습니다.</p>
            {view === 'net' ? (
              <ChartContainer config={{}} className="h-72">
                <ComposedChart data={slots} accessibilityLayer={false} margin={{ top: 22, right: 4, bottom: 0, left: 0 }} className="cursor-pointer" onClick={(state) => pick(state?.activeLabel)}>
                  <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
                  {lit && <ReferenceArea x1={lit.start_date} x2={lit.end_date} fill={NET} fillOpacity={0.1} />}
                  {axis}
                  <YAxis width={wide ? 84 : 0} hide={!wide} ticks={range} domain={[range[0], range[range.length - 1]]} axisLine={false} tickLine={false} tickFormatter={compact} />
                  {noSnapshot}
                  <ChartTooltip cursor={{ stroke: AXIS, strokeOpacity: 0.4 }} filterNull={false} content={<SlotTip />} />
                  <Area dataKey="net" type="linear" baseValue={range[0]} stroke="none" fill={NET} fillOpacity={0.09} activeDot={false} isAnimationActive={false} connectNulls={false} />
                  <Line dataKey="net" type="linear" stroke={NET} strokeWidth={2} connectNulls={false} isAnimationActive={false} activeDot={{ r: 6 }}
                    dot={(props: { cx?: number; cy?: number; payload?: SnapshotSlot }) => {
                      const slot = props.payload
                      if (!slot || slot.net == null || props.cy == null) return <g key={slot?.key} />
                      const on = lit != null && (slot.key === lit.start_date || slot.key === lit.end_date)
                      return <circle key={slot.key} cx={props.cx} cy={props.cy} r={on ? 5.5 : 4} fill={on ? NET : 'var(--ds-bg-surface)'} stroke={NET} strokeWidth={2} />
                    }}>
                    {/* 내려오는 선 위에 금액이 겹치지 않게, 직전보다 줄었으면 점 아래에 적는다. */}
                    <LabelList dataKey="net" content={({ index, x, y, value }) => slots[index ?? -1]?.key === last?.key && value != null
                      ? <text x={Number(x) + 8} y={Number(y) + ((slots[(index ?? 0) - 1]?.net ?? -Infinity) > Number(value) ? 22 : -12)} textAnchor="end" stroke="var(--ds-bg-surface)" strokeWidth={4} paintOrder="stroke" className="tnum fill-foreground font-semibold">{compact(Number(value))}</text> : null} />
                  </Line>
                </ComposedChart>
              </ChartContainer>
            ) : <>
              <SwatchLegend label="막대 색 설명" items={[[NET, '자산, 0 위쪽'], [DEBT, '부채, 0 아래쪽']]} />
              <ChartContainer config={{}} className="h-72">
                <ComposedChart data={slots} stackOffset="sign" accessibilityLayer={false} margin={{ top: 10, right: 4, bottom: 0, left: 0 }} className="cursor-pointer" onClick={(state) => pick(state?.activeLabel)}>
                  <CartesianGrid stroke="var(--ds-chart-grid)" vertical={false} />
                  {axis}
                  <YAxis width={wide ? 60 : 0} hide={!wide} ticks={both} domain={[both[0], both[both.length - 1]]} axisLine={false} tickLine={false} tickFormatter={axisWon} />
                  {noSnapshot}
                  <ReferenceLine y={0} stroke={AXIS} strokeOpacity={0.5} />
                  <ChartTooltip cursor={{ fill: 'var(--ds-chart-grid)', fillOpacity: 0.5 }} filterNull={false} content={<SlotTip />} />
                  <Bar dataKey="assets" stackId="totals" fill={NET} maxBarSize={34} isAnimationActive={false} />
                  <Bar dataKey="debts" stackId="totals" fill={DEBT} maxBarSize={34} isAnimationActive={false} />
                </ComposedChart>
              </ChartContainer>
            </>}
            <DataTable collapsed label="스냅샷별 금액" headers={['스냅샷 날짜', '순자산', '자산', '부채']} rows={slots.map((slot) => ({
              key: slot.key,
              cells: slot.date
                ? [formatDateKo(slot.date), slot.net == null ? EM_DASH : formatNetWon(slot.net), slot.assets == null ? EM_DASH : formatNetWon(slot.assets), slot.debts == null ? EM_DASH : formatNetWon(Math.abs(slot.debts))]
                : [slot.key, '스냅샷 없음', EM_DASH, EM_DASH],
            }))} />
          </>}
      </Panel>
    </Section>
  )
}
