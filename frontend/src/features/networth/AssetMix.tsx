import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CellTips, Panel, Section } from '../../ds/layout'
import { formatNetWon, formatPct, formatWonCompact } from '../../ds/format'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import type { AssetSnapshotItemResponse, NetWorthBreakdownResponse } from '../../types/asset'
import { loadErrorMessage } from '../analysis/text'
import { displayTier } from '../assets/liquidityTier'
import { AssetLiquidityEditor } from './AssetLiquidityEditor'
import { TIERS } from './liquidityTiers'
import { decimal } from './netWorthSeries'

const VIEW = [{ value: 'kind', label: '종류별' }, { value: 'liquidity', label: '쓸 수 있는 때' }] as const
const COLORS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((index) => `var(--ds-chart-${index})`)
const OTHER = 'var(--ds-chart-other)'

interface Part { label: string; amount: number; color: string; note?: string }

function Mix({ parts, label }: { parts: Part[]; label: string }) {
  const total = parts.reduce((sum, part) => sum + part.amount, 0)
  return <>
    <CellTips><div aria-hidden="true" className="flex h-8 gap-0.5 overflow-hidden rounded-md">
      {parts.filter((part) => part.amount > 0).map((part) => <i key={part.label} data-tip={`${part.label} ${formatNetWon(part.amount)}`} className="min-w-1 rounded-[3px]" style={{ flex: `${part.amount} 0 0`, background: part.color }} />)}
    </div></CellTips>
    <ul aria-label={label} className="grid gap-3 text-label">
      {parts.map((part) => <li key={part.label} className="flex items-center gap-2.5">
        <i aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: part.color }} />
        <span className="min-w-0 flex-1 break-words">{part.label}{part.note ? <span className="ml-1.5 text-caption text-muted-foreground">{part.note}</span> : null}</span>
        <span className="tnum text-caption text-muted-foreground">{total > 0 ? formatPct(part.amount / total * 100) : ''}</span>
        <span className="tnum min-w-28 text-right font-semibold">{formatNetWon(part.amount)}</span>
      </li>)}
    </ul>
  </>
}

/** 자산이 무엇으로 이루어졌는지. 종류는 스냅샷 분류, 쓸 수 있는 때는 사람이 정한 등급이다. */
export function AssetMix({ breakdown, rows }: {
  breakdown: { data?: NetWorthBreakdownResponse; isLoading: boolean; error: unknown; refetch: () => unknown }
  rows: { data: AssetSnapshotItemResponse[]; date: string | null; isLoading: boolean; error: unknown; refetch: () => unknown }
}) {
  const [view, setView] = useState<'kind' | 'liquidity'>('kind')
  const source = view === 'kind' ? breakdown : rows
  const items = (breakdown.data?.items ?? []).map((item) => ({ ...item, value: Math.abs(decimal(item.amount) ?? 0) })).sort((a, b) => b.value - a.value)
  const kinds = items.filter((item) => item.side === 'asset').map((item, index): Part => ({ label: item.category, amount: item.value, color: COLORS[index] ?? OTHER }))
  const debts = items.filter((item) => item.side !== 'asset')
  const tierOf = (tier: string | null) => rows.data.filter((row) => displayTier(row.liquidity_tier) === tier)
  const sum = (list: AssetSnapshotItemResponse[]) => list.reduce((total, row) => total + (decimal(row.amount) ?? 0), 0)
  const unassigned = tierOf(null)
  const tiers: Part[] = [
    ...TIERS.map((tier, index): Part => ({ label: tier.label, amount: sum(tierOf(tier.value)), color: COLORS[[4, 0, 9][index]] })),
    ...(unassigned.length ? [{ label: '등급 미지정', note: `${unassigned.length}건`, amount: sum(unassigned), color: OTHER }] : []),
  ]
  const total = decimal(breakdown.data?.asset_total)
  const description = view === 'kind'
    ? (total != null && breakdown.data?.snapshot_date ? `${breakdown.data.snapshot_date} 기준 · 모두 ${formatWonCompact(total)}` : undefined)
    : rows.date ? `자산 스냅샷 ${rows.date} · 사람이 정한 등급` : '자산 스냅샷 없음'

  return (
    <Section title="자산 구성" description={description} className="grid-rows-[auto_1fr]"
      action={<SegmentedControl ariaLabel="자산 묶는 기준" options={VIEW} value={view} onChange={setView} />}>
      <Panel className="grid content-start gap-4 p-4 md:p-5">
        {source.isLoading ? <ListSkeleton rows={5} /> : source.error ? <ErrorState message={loadErrorMessage(source.error)} onRetry={() => void source.refetch()} />
          : view === 'kind' ? (kinds.length === 0 ? <EmptyState message="구성 데이터가 없습니다" /> : <>
            <Mix parts={kinds} label="종류별 자산" />
            {debts.length > 1 ? <dl aria-label="종류별 부채" className="tnum grid gap-2 border-t border-ui-border pt-3 text-caption">
              {debts.map((item) => <div key={item.category} className="flex justify-between gap-3"><dt className="text-muted-foreground">부채 · {item.category}</dt><dd>{formatNetWon(item.value)}</dd></div>)}
            </dl> : null}
          </>)
          : rows.data.length === 0 ? <EmptyState message="유동성을 정할 자산이 없습니다." /> : <>
            <Mix parts={tiers} label="쓸 수 있는 때별 자산" />
            <Link to="/cleanup/assets" className="w-fit text-caption font-medium text-accent hover:underline">자산 정리에서 등급 정하기</Link>
            <AssetLiquidityEditor rows={rows.data} />
          </>}
      </Panel>
    </Section>
  )
}
