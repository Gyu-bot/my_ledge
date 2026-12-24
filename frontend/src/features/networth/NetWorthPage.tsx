import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Gap, Figures, FiguresSkeleton, PageBody, type Figure, PAIRED_SECTIONS } from '../../ds/layout'
import { Skeleton } from '../../ds/Skeleton'
import { Provenance } from '../../ds/Provenance'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { EM_DASH, formatNetWon, formatPct, formatSignedWon, formatWonCompact } from '../../ds/format'
import { PageHeader } from '../../shell/PageHeader'
import { useAssetSnapshotCompare, useAssetSnapshots, useNetWorthBreakdown, useNetWorthHistory } from '../../hooks/useAssets'
import { useNetWorthIntervals, useNetWorthMonths } from '../../hooks/useNetWorth'
import { useProfile } from '../../hooks/useProfile'
import { formatDateKo } from '../analysis/periods'
import { AssetMix } from './AssetMix'
import { EmergencyFundCard } from './EmergencyFundCard'
import { Holdings } from './Holdings'
import { NetWorthHistory } from './NetWorthHistory'
import { decimal, snapshotSlots } from './netWorthSeries'
import type { SnapshotPair } from './pairs'
import { useViewParam } from '../../hooks/useViewParam'
import { ReconciliationSection } from './ReconciliationSection'
import { cn } from '../../lib/utils'

const COMPARE_OPTIONS = [
  { value: 'latest', label: '직전과 비교' },
  { value: 'closed', label: '마감월끼리 비교' },
] as const

/** 자산·부채 (Implentation-plan.md 3.1, Q5) — 스냅샷 순자산과 구성, 구간별 대조, 비상금 개월 수.
 *  기록된 스냅샷과 거래만 쓴다. 실시간 잔액·시세·이자 추정·전망은 두지 않는다. */
export function NetWorthPage() {
  const [compareMode, setCompareMode] = useViewParam('compare', ['latest', 'closed'] as const, 'latest')
  const [searchParams, setSearchParams] = useSearchParams()
  const startParam = searchParams.get('start')
  const endParam = searchParams.get('end')
  const pair: SnapshotPair | null = startParam && endParam ? { start_date: startParam, end_date: endParam } : null
  const intervals = useNetWorthIntervals()
  const months = useNetWorthMonths()
  const monthParam = searchParams.get('month')
  const snapshots = useAssetSnapshots()
  const history = useNetWorthHistory()
  const compare = useAssetSnapshotCompare(compareMode === 'closed' ? 'last_closed_month_vs_previous_closed_month' : 'latest_available_vs_previous_available')
  const breakdown = useNetWorthBreakdown()
  const profile = useProfile()

  function selectPair(next: SnapshotPair | null) {
    setSearchParams((current) => {
      const params = new URLSearchParams(current)
      if (next) {
        params.set('start', next.start_date)
        params.set('end', next.end_date)
      } else {
        params.delete('start')
        params.delete('end')
      }
      params.delete('month')
      return params
    }, { replace: true })
  }

  function selectMonth(period: string) {
    setSearchParams((current) => {
      const params = new URLSearchParams(current)
      params.delete('start')
      params.delete('end')
      params.set('month', period)
      return params
    }, { replace: true })
  }

  const latest = [...(snapshots.data?.items ?? [])].reverse().find((item) => item.asset_total && item.liability_total && item.net_worth)
  const compareData = compare.data
  const current = compareData?.current ?? latest
  const netWorth = decimal(current?.net_worth)
  const assetTotal = decimal(current?.asset_total)
  const liabilityTotal = decimal(current?.liability_total)
  const negativeExcluded = decimal(current?.negative_asset_excluded_total)
    ?? (current?.snapshot_date === breakdown.data?.snapshot_date ? decimal(breakdown.data?.negative_asset_excluded_total) : null) ?? 0
  const baselineNetWorth = decimal(compareData?.baseline?.net_worth)
  const change = decimal(compareData?.delta?.net_worth)
  const changePct = baselineNetWorth != null && baselineNetWorth > 0 ? compareData?.delta?.net_worth_pct : null
  const creditHistory = [...(profile.data?.credit_score_history ?? [])].filter((item) => item.credit_score_kcb != null)

  const slots = useMemo(() => snapshotSlots(history.data?.items ?? [], snapshots.data?.items ?? []), [history.data?.items, snapshots.data?.items])
  const recent = intervals.data?.intervals[0]
  // 주소에 스냅샷 구간이 있으면 그 구간을, 없으면 고른 달(기본은 가장 최근 마감월)을 본다.
  const monthList = months.data?.months ?? []
  const month = pair
    ? monthList.find((item) => item.start_snapshot_date === pair.start_date && item.end_snapshot_date === pair.end_date) ?? null
    : monthList.find((item) => item.period === monthParam) ?? monthList[0] ?? null
  const chosen = pair ?? (month ? { start_date: month.start_snapshot_date, end_date: month.end_snapshot_date } : null)
  const shownPair = chosen ?? (recent && !months.isLoading ? { start_date: recent.start_snapshot_date, end_date: recent.end_snapshot_date } : null)
  const snapshotRows = (snapshots.data?.asset_items ?? []).filter((item) => item.snapshot_date === breakdown.data?.snapshot_date)
  const liquidityRows = (snapshots.data?.asset_items ?? []).filter((asset) => asset.side === 'asset' && asset.snapshot_date === latest?.snapshot_date && (decimal(asset.amount) ?? -1) >= 0)

  const changeText = change == null ? '비교 가능한 기준 스냅샷이 없습니다' : `${formatSignedWon(change, { compact: true })}${changePct != null ? ` (${formatPct(changePct * 100)})` : ''}`
  const figures: Figure[] = [
    {
      label: '순자산',
      value: <span className="inline-flex items-center gap-1.5">{netWorth != null ? formatNetWon(netWorth, { compact: true }) : EM_DASH}
        <Provenance title="순자산 비교 기준" rows={[
          { label: '현재 기준', value: current?.snapshot_date ? formatDateKo(current.snapshot_date) : EM_DASH },
          { label: '현재 순자산', value: netWorth != null ? formatNetWon(netWorth) : EM_DASH },
          { label: '비교 기준', value: compareData?.baseline?.snapshot_date ? formatDateKo(compareData.baseline.snapshot_date) : '비교 스냅샷 없음' },
          { label: '비교 순자산', value: baselineNetWorth != null ? formatNetWon(baselineNetWorth) : EM_DASH },
        ]} note={compareData?.can_compare ? '두 스냅샷 모두 음수 자산 행을 제외한 동일 기준입니다.' : '선택한 기간에 비교 가능한 스냅샷이 없습니다. 마감월 비교에는 각 월말의 저장 스냅샷이 필요합니다.'} />
      </span>,
      note: compareData?.baseline && change != null && compareData.baseline.snapshot_date ? `${formatDateKo(compareData.baseline.snapshot_date)}보다 ${changeText}` : changeText,
    },
    {
      label: '자산',
      value: <span className="inline-flex items-center gap-1.5">{assetTotal != null ? formatWonCompact(assetTotal) : EM_DASH}
        {negativeExcluded < 0 ? <Provenance title="총자산 계산 기준"
          rows={[{ label: '원본 음수 자산 합계', value: formatSignedWon(negativeExcluded) }, { label: '합산 기준', value: '0원 이상 자산 − 부채' }]}
          note="마이너스 통장처럼 음수로 잡힌 자산 행은 부채 행과 이중 계산되지 않도록 총자산에서 제외합니다." /> : null}
      </span>,
    },
    { label: '부채', value: liabilityTotal != null ? formatWonCompact(liabilityTotal) : EM_DASH },
    ...(profile.data?.credit_score_kcb != null ? [{
      label: '신용점수 (KCB)',
      value: <span className="inline-flex items-center gap-1.5"><span>{profile.data.credit_score_kcb}</span>
        <Provenance title="프로필 출처" rows={creditHistory.slice(-6).map((item) => ({ label: formatDateKo(item.snapshot_date), value: `${item.credit_score_kcb}점` }))} note="뱅크샐러드 고객정보에 담긴 점수입니다." />
      </span>,
    }] : []),
  ]

  return (
    <>
      <PageHeader title="자산·부채"
        controls={<SegmentedControl ariaLabel="순자산 비교 기준" options={COMPARE_OPTIONS} value={compareMode} onChange={setCompareMode} />}
        meta={current ? <span className="tnum">{formatDateKo(current.snapshot_date)} 기준{compareData?.is_stale ? <span className="text-warn"><Gap />! 오래됨</span> : null}</span> : snapshots.isLoading ? <Skeleton className="h-[18px] w-32" /> : undefined} />
      <PageBody>
        {snapshots.isLoading ? <FiguresSkeleton labels={['순자산', '자산', '부채']} /> : <Figures label="자산·부채 핵심 지표" items={figures} />}
        <NetWorthHistory slots={slots} loading={history.isLoading} error={history.error} onRetry={() => void history.refetch()} selected={shownPair} onPick={selectPair} />
        <ReconciliationSection intervals={intervals.data} intervalsLoading={intervals.isLoading} intervalsError={intervals.error}
          onRetryIntervals={() => void intervals.refetch()} pair={chosen} onSelect={selectPair}
          months={months} month={month} staleMonth={!pair && monthParam != null && month?.period !== monthParam && months.data != null} onSelectMonth={selectMonth} />
        <div className={cn('grid gap-7 lg:grid-cols-2 lg:gap-4', PAIRED_SECTIONS)}>
          <AssetMix breakdown={breakdown} rows={{ data: liquidityRows, isLoading: snapshots.isLoading, error: snapshots.error, refetch: snapshots.refetch }} />
          <EmergencyFundCard />
        </div>
        <Holdings breakdown={breakdown} summaryDate={current?.snapshot_date ?? null} rows={{ data: snapshotRows, isLoading: snapshots.isLoading, error: snapshots.error, refetch: snapshots.refetch }} />
      </PageBody>
    </>
  )
}
