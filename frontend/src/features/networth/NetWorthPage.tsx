import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Figures, PageBody, type Figure } from '../../ds/layout'
import { Provenance } from '../../ds/Provenance'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { Skeleton } from '../../components/ui/skeleton'
import { EM_DASH, formatNetWon, formatPct, formatSignedWon, formatWonCompact } from '../../ds/format'
import { PageHeader } from '../../shell/PageHeader'
import { useAssetSnapshotCompare, useAssetSnapshots, useLoanSummary, useNetWorthBreakdown, useNetWorthHistory } from '../../hooks/useAssets'
import { useNetWorthIntervals } from '../../hooks/useNetWorth'
import { useProfile } from '../../hooks/useProfile'
import type { SnapshotComparisonMode } from '../../types/asset'
import { formatDateKo } from '../analysis/periods'
import { AssetMix } from './AssetMix'
import { EmergencyFundCard } from './EmergencyFundCard'
import { Holdings } from './Holdings'
import { NetWorthHistory } from './NetWorthHistory'
import { decimal, snapshotSlots } from './netWorthSeries'
import type { SnapshotPair } from './pairs'
import { ReconciliationSection } from './ReconciliationSection'

const COMPARE_OPTIONS = [
  { value: 'latest_available_vs_previous_available', label: '최신↔직전' },
  { value: 'last_closed_month_vs_previous_closed_month', label: '마감월↔직전 마감월' },
] as const

/** 자산·부채 (Implentation-plan.md 3.1, Q5) — 스냅샷 순자산과 구성, 구간별 대조, 비상금 개월 수.
 *  기록된 스냅샷과 거래만 쓴다. 실시간 잔액·시세·이자 추정·전망은 두지 않는다. */
export function NetWorthPage() {
  const [compareMode, setCompareMode] = useState<SnapshotComparisonMode>('latest_available_vs_previous_available')
  const [searchParams, setSearchParams] = useSearchParams()
  const startParam = searchParams.get('start')
  const endParam = searchParams.get('end')
  const pair: SnapshotPair | null = startParam && endParam ? { start_date: startParam, end_date: endParam } : null
  const intervals = useNetWorthIntervals()
  const snapshots = useAssetSnapshots()
  const history = useNetWorthHistory()
  const compare = useAssetSnapshotCompare(compareMode)
  const breakdown = useNetWorthBreakdown()
  const loans = useLoanSummary()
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
  const loanCount = loans.data?.items.length ?? 0

  const slots = useMemo(() => snapshotSlots(history.data?.items ?? [], snapshots.data?.items ?? []), [history.data?.items, snapshots.data?.items])
  const recent = intervals.data?.intervals[0]
  const shownPair = pair ?? (recent ? { start_date: recent.start_snapshot_date, end_date: recent.end_snapshot_date } : null)
  const liquidityRows = (snapshots.data?.asset_items ?? []).filter((asset) => asset.side === 'asset' && asset.snapshot_date === latest?.snapshot_date && (decimal(asset.amount) ?? -1) >= 0)

  const changeText = change == null ? '비교 가능한 기준 스냅샷이 없습니다' : `${formatSignedWon(change, { compact: true })}${changePct != null ? ` (${formatPct(changePct * 100)})` : ''}`
  const figures: Figure[] = [
    {
      label: '순자산',
      value: <span className="inline-flex items-center gap-1.5">{netWorth != null ? formatNetWon(netWorth, { compact: true }) : EM_DASH}
        <Provenance title="순자산 비교 기준" rows={[
          { label: '현재 기준', value: current?.snapshot_date ?? EM_DASH },
          { label: '현재 순자산', value: netWorth != null ? formatNetWon(netWorth) : EM_DASH },
          { label: '비교 기준', value: compareData?.baseline?.snapshot_date ?? '비교 스냅샷 없음' },
          { label: '비교 순자산', value: baselineNetWorth != null ? formatNetWon(baselineNetWorth) : EM_DASH },
        ]} note={compareData?.can_compare ? '두 스냅샷 모두 음수 자산 행을 제외한 동일 기준입니다.' : '선택한 기간에 비교 가능한 스냅샷이 없습니다. 마감월 비교에는 각 월말의 저장 스냅샷이 필요합니다.'} />
      </span>,
      note: compareData?.baseline && change != null ? `${compareData.baseline.snapshot_date} 대비 ${changeText}` : changeText,
    },
    {
      label: '자산',
      value: <span className="inline-flex items-center gap-1.5">{assetTotal != null ? formatWonCompact(assetTotal) : EM_DASH}
        {negativeExcluded < 0 ? <Provenance title="총자산 계산 기준"
          rows={[{ label: '원본 음수 자산 합계', value: formatSignedWon(negativeExcluded) }, { label: '합산 기준', value: '0원 이상 자산 − 부채' }]}
          note="마이너스 통장처럼 음수로 잡힌 자산 행은 부채 행과 이중 계산되지 않도록 총자산에서 제외합니다." /> : null}
      </span>,
      note: negativeExcluded < 0 ? '음수 잔액은 부채로 셈' : undefined,
    },
    { label: '부채', value: liabilityTotal != null ? formatWonCompact(liabilityTotal) : EM_DASH, note: loanCount > 0 ? `대출 ${loanCount}건` : undefined },
    ...(profile.data?.credit_score_kcb != null ? [{
      label: '신용점수 (KCB)',
      value: <span className="inline-flex items-center gap-1.5"><span>{profile.data.credit_score_kcb}</span>
        <Provenance title="프로필 출처" rows={creditHistory.slice(-6).map((item) => ({ label: item.snapshot_date, value: `${item.credit_score_kcb}점` }))} note="BankSalad 고객정보 스냅샷입니다. 이름·이메일은 저장하지 않습니다." />
      </span>,
      note: profile.data.snapshot_date ? formatDateKo(profile.data.snapshot_date) : undefined,
    }] : []),
  ]

  return (
    <>
      <PageHeader title="자산·부채" lead="스냅샷으로 본 재산의 변화입니다."
        help="이 화면은 기록된 스냅샷과 거래만 씁니다. 대출·할부·정기 지급의 월 부담과 남은 회차는 약정에서 봅니다."
        controls={<SegmentedControl ariaLabel="스냅샷 비교 모드" options={COMPARE_OPTIONS} value={compareMode} onChange={setCompareMode} />}
        meta={current ? <span className="tnum">스냅샷 {current.snapshot_date}{compareData?.is_stale ? <span className="text-warn"> · ! 오래됨</span> : null}</span> : undefined} />
      <PageBody>
        {snapshots.isLoading ? <Skeleton className="h-24 w-full" /> : <Figures label="자산·부채 핵심 지표" items={figures} />}
        <NetWorthHistory slots={slots} loading={history.isLoading} error={history.error} onRetry={() => void history.refetch()} selected={shownPair} onPick={selectPair} />
        <ReconciliationSection intervals={intervals.data} intervalsLoading={intervals.isLoading} intervalsError={intervals.error}
          onRetryIntervals={() => void intervals.refetch()} pair={pair} onSelect={selectPair} />
        <div className="grid gap-7 lg:grid-cols-2 lg:gap-4 [&>*]:min-w-0">
          <AssetMix breakdown={breakdown} rows={{ data: liquidityRows, date: latest?.snapshot_date ?? null, isLoading: snapshots.isLoading, error: snapshots.error, refetch: snapshots.refetch }} />
          <EmergencyFundCard />
        </div>
        <Holdings />
      </PageBody>
    </>
  )
}
