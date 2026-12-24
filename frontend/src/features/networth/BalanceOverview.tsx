import { useState } from 'react'
import { Bar, BarChart, Cell, LabelList, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../components/ui/chart'
import { Button } from '../../components/ui/button'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import { Panel } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import type { AssetSnapshotItemResponse, NetWorthBreakdownResponse } from '../../types/asset'
import { loadErrorMessage } from '../analysis/text'
import { DataTable } from '../spending-analysis/AnalysisPrimitives'
import { decimal } from './netWorthSeries'

// 순자산 기록의 "자산과 부채" 그래프와 같은 색
const OWNED = 'var(--ds-chart-1)'
const OWED = 'var(--ds-chart-2)'
const NET = 'var(--ds-chart-axis)'
const SHOWN = 5

interface Item { key: string; name: string; kind: string; amount: number }

interface SizeBar { label: string; amount: number; range: [number, number]; color: string }

function SizeTip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: SizeBar }> }) {
  const bar = payload?.[0]?.payload
  if (!active || !bar) return null
  return <div className="tnum rounded-md bg-foreground px-2.5 py-1.5 text-caption text-background"><p className="font-semibold">{bar.label}</p><p>{formatNetWon(bar.amount)}</p></div>
}

/** 세 값을 한 눈금에 놓는다. 순자산은 갚을 것이 끝나는 자리에서 시작한다. */
function SizeChart({ bars, min, max }: { bars: SizeBar[]; min: number; max: number }) {
  const wide = useMediaQuery('(min-width: 560px)', true)
  return <>
    <p className="sr-only">{bars.map((bar) => `${bar.label} ${formatNetWon(bar.amount)}`).join(', ')}</p>
    <ChartContainer config={{}} className="h-28">
      <BarChart layout="vertical" data={bars} accessibilityLayer={false} margin={{ top: 0, right: wide ? 132 : 92, bottom: 0, left: 0 }}>
        <XAxis type="number" hide domain={[min, max]} />
        <YAxis type="category" dataKey="label" interval={0} width={wide ? 76 : 52} axisLine={false} tickLine={false} tick={({ y, payload }: { y: number | string; payload: { value: string } }) => <text x={0} y={y} dy="0.35em" className="fill-foreground text-label">{payload.value}</text>} />
        <ChartTooltip cursor={{ fill: 'var(--ds-chart-grid)', fillOpacity: 0.5 }} content={<SizeTip />} />
        {/* 폭이 0인 막대는 빠지면서 뒤 막대의 금액이 한 칸씩 밀리므로, 0원에도 보이지 않는 폭을 준다. */}
        <Bar dataKey="range" barSize={20} radius={[0, 4, 4, 0]} minPointSize={0.01} isAnimationActive={false}>
          {bars.map((bar) => <Cell key={bar.label} fill={bar.color} />)}
          <LabelList content={({ x, y, width, height, index }) => {
            const bar = bars[index ?? -1]
            return bar ? <text x={Number(x) + Number(width) + 8} y={Number(y) + Number(height) / 2} dy="0.35em" className="tnum fill-foreground text-label font-semibold">{formatNetWon(bar.amount, { compact: !wide })}</text> : null
          }} />
        </Bar>
      </BarChart>
    </ChartContainer>
  </>
}

/** 목록 줄에 붙는 가는 막대. 위 그래프와 같은 최댓값을 기준으로 한다. */
function ItemBar({ amount, max, color }: { amount: number; max: number; color: string }) {
  return <i aria-hidden="true" className="block h-1.5 min-w-0.5 rounded-r-[4px]" style={{ width: `${amount / max * 100}%`, background: color }} />
}

function BigItems({ title, items, max, color, empty }: { title: string; items: Item[]; max: number; color: string; empty: string }) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, SHOWN)
  const rest = items.slice(shown.length)
  return <Panel className="grid content-start gap-3 p-4 md:p-5">
    <h3 className="text-label font-semibold">{title}</h3>
    {items.length === 0 ? <p className="text-label text-muted-foreground">{empty}</p> : <ul aria-label={title} className="grid gap-3">
      {shown.map((item) => <li key={item.key} className="grid gap-1">
        <span className="flex items-baseline justify-between gap-3 text-label">
          <span className="min-w-0 break-words">{item.name}{item.kind !== item.name ? <span className="ml-1.5 text-caption text-muted-foreground">{item.kind}</span> : null}</span>
          <span className="tnum shrink-0 font-semibold">{formatNetWon(item.amount)}</span>
        </span>
        <ItemBar amount={item.amount} max={max} color={color} />
      </li>)}
      {rest.length ? <li className="grid gap-1">
        <span className="flex items-baseline justify-between gap-3 text-label text-muted-foreground"><span>그 밖의 {rest.length}개</span><span className="tnum shrink-0">{formatNetWon(rest.reduce((sum, item) => sum + item.amount, 0))}</span></span>
        <ItemBar amount={rest.reduce((sum, item) => sum + item.amount, 0)} max={max} color="var(--ds-chart-other)" />
      </li> : null}
    </ul>}
    {items.length > SHOWN ? <Button variant="outline" size="sm" className="w-fit" aria-label={`${title} ${all ? '큰 것만 보기' : '모두 보기'}`} aria-expanded={all} onClick={() => setAll(!all)}>{all ? '큰 것만 보기' : `${items.length}개 모두 보기`}</Button> : null}
  </Panel>
}

/** 총자산·총부채·순자산을 한 눈금에 놓고, 큰 항목을 같은 눈금으로 잇는다. 합계는 응답 값을 그대로 쓴다. */
export function BalanceOverview({ breakdown, rows }: {
  breakdown: { data?: NetWorthBreakdownResponse; isLoading: boolean; error: unknown; refetch: () => unknown }
  rows: { data: AssetSnapshotItemResponse[]; isLoading: boolean; error: unknown; refetch: () => unknown }
}) {
  const data = breakdown.data
  const owned = decimal(data?.asset_total)
  const owed = decimal(data?.liability_total)
  const net = decimal(data?.net_worth)
  if (breakdown.isLoading) return <Panel className="p-4 md:p-5"><ListSkeleton rows={4} /></Panel>
  if (breakdown.error) return <Panel className="p-4 md:p-5"><ErrorState message={loadErrorMessage(breakdown.error)} onRetry={() => void breakdown.refetch()} /></Panel>
  if (!data?.snapshot_date || owned == null || owed == null || net == null) return <Panel className="p-4 md:p-5"><EmptyState message="스냅샷 데이터가 없습니다" actionLabel="가져오기" actionTo="/records/import" /></Panel>

  // `/assets/snapshots`는 자산 행만 준다. 부채 행은 합계와 같은 응답에서 읽는다.
  const all = [...rows.data.map((row) => ({ ...row, side: 'asset' })), ...data.liability_items.map((row) => ({ ...row, side: 'liability' }))]
    .map((row) => ({ key: String(row.id), side: row.side, name: row.product_name || row.category, kind: row.category, amount: decimal(row.amount) }))
  const positive = (side: 'asset' | 'liability') => all.flatMap((row) => row.side === side && row.amount != null && row.amount > 0 ? [{ ...row, amount: row.amount }] : []).sort((a, b) => b.amount - a.amount)
  const assets = positive('asset')
  const debts = positive('liability')
  // 마이너스로 적힌 부채가 있으면 항목이 합계보다 클 수 있어, 양수 항목의 합까지 눈금에 넣는다.
  const max = Math.max(owned, owed, ...[assets, debts].map((list) => list.reduce((sum, row) => sum + row.amount, 0)), 1)
  const negative = all.filter((row) => row.amount != null && row.amount < 0)
  const empty = all.filter((row) => row.amount == null || row.amount === 0)
  const excluded = decimal(data.negative_asset_excluded_total) ?? 0
  const bars: SizeBar[] = [
    { label: '가진 것', amount: owned, range: [0, owned], color: OWNED },
    { label: '갚을 것', amount: owed, range: [Math.min(0, owed), Math.max(0, owed)], color: OWED },
    { label: '순자산', amount: net, range: [Math.min(owned, owed), Math.max(owned, owed)], color: NET },
  ]
  const names = (list: typeof all) => list.map((row) => row.name).join(', ')
  return <>
    <Panel className="grid gap-3 p-4 md:p-5">
      <SizeChart bars={bars} min={Math.min(0, owed)} max={max} />
      {net < 0 ? <p className="text-caption text-muted-foreground">갚을 것이 가진 것보다 많아, 순자산 막대는 모자라는 만큼입니다.</p> : null}
      {excluded < 0 || negative.length || empty.length ? <ul aria-label="막대에 없는 항목" className="tnum grid gap-0.5 text-caption text-muted-foreground">
        {excluded < 0 ? <li>마이너스로 적힌 자산 {formatSignedWon(excluded)}은 가진 것에 넣지 않았습니다{negative.some((row) => row.side === 'asset') ? `: ${names(negative.filter((row) => row.side === 'asset'))}` : ''}.</li> : null}
        {negative.some((row) => row.side !== 'asset') ? <li>마이너스로 적힌 부채는 막대가 없습니다: {names(negative.filter((row) => row.side !== 'asset'))}.</li> : null}
        {empty.length ? <li>금액이 0원이거나 비어 있는 항목 {empty.length}개는 막대가 없습니다: {names(empty)}.</li> : null}
      </ul> : null}
      <DataTable collapsed label="가진 것과 갚을 것" headers={['항목', '금액']} rows={bars.map((bar) => ({ key: bar.label, cells: [bar.label, formatNetWon(bar.amount)] }))} />
    </Panel>
    {rows.isLoading ? <Panel className="p-4 md:p-5"><ListSkeleton rows={4} /></Panel>
      : rows.error ? <Panel className="p-4 md:p-5"><ErrorState message={loadErrorMessage(rows.error)} onRetry={() => void rows.refetch()} /></Panel>
        : <div className="grid gap-3.5 lg:grid-cols-2 [&>*]:min-w-0">
          <BigItems title="가진 것 가운데 큰 항목" items={assets} max={max} color={OWNED} empty="자산 항목이 없습니다." />
          <BigItems title="갚을 것 가운데 큰 항목" items={debts} max={max} color={OWED} empty="갚을 돈이 없습니다." />
        </div>}
  </>
}
