import { useState } from 'react'
import { toast } from 'sonner'
import { CircleAlert } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { EM_DASH, formatNetWon } from '../../ds/format'
import { Gap, ItemTitle, Notice, PageBody, Panel, Section } from '../../ds/layout'
import { Pick } from '../../ds/Pick'
import { RowsSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useAssetSnapshots, usePatchAssetLiquidity, usePatchTossGroupLiquidity } from '../../hooks/useAssets'
import { useSelectedInvestments } from '../../hooks/useSourcePolicy'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import { PageHeader } from '../../shell/PageHeader'
import type { AssetLiquidityPatchRequest, AssetSnapshotItemResponse } from '../../types/asset'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { cashDecisionText } from '../assets/cashDecisionText'
import { InvestmentSourceNotes } from '../assets/InvestmentSourceNotes'
import { displayTier } from '../assets/liquidityTier'
import { AssetGroupRow } from './AssetGroupRow'
import { CASH_CHOICES, TIER_CHOICES, assetIcon, assetName, cashChoice } from './assetChoices'
import { LoanTermsSection } from './LoanTermsSection'
import { TossCurrentHoldings } from './TossCurrentHoldings'

const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3 md:grid-cols-[minmax(0,1fr)_auto_186px] md:px-[18px] lg:grid-cols-[minmax(0,1fr)_120px_186px_186px]'
const NOTICE_LIMIT = 3

const undecided = (asset: AssetSnapshotItemResponse) => !displayTier(asset.liquidity_tier) || asset.cash_equivalent_effective == null

function AssetRow({ asset, disabled, onSave }: { asset: AssetSnapshotItemResponse; disabled: boolean; onSave: (asset: AssetSnapshotItemResponse, data: AssetLiquidityPatchRequest) => void }) {
  const name = assetName(asset)
  const tier = displayTier(asset.liquidity_tier)
  const cash = cashChoice(asset)
  return (
    <li aria-label={name} className={cn(ROW, 'border-t border-ui-border first:border-t-0 hover:bg-bg-hover')}>
      <ItemTitle icon={assetIcon(asset)} title={name} sub={asset.category} />
      <p className="tnum text-right text-label font-semibold">{asset.amount ? formatNetWon(Number(asset.amount)) : EM_DASH}</p>
      <div className="col-span-2 grid justify-items-start gap-1 md:col-span-1">
        <span aria-hidden="true" className="text-caption text-muted-foreground lg:hidden">쓸 수 있는 때</span>
        <Pick label={`${name} 쓸 수 있는 때`} options={TIER_CHOICES} value={tier} disabled={disabled} onChange={(value) => { if (value !== tier) onSave(asset, { liquidity_tier: value }) }} />
        {tier ? <button type="button" disabled={disabled} aria-label={`${name} 쓸 수 있는 때 지우기`} className="text-caption text-muted-foreground hover:underline disabled:no-underline" onClick={() => onSave(asset, { liquidity_tier: null })}>정한 값 지우기</button>
          : <span className="text-caption text-warn">! 정하지 않음</span>}
      </div>
      <div className="col-span-2 grid justify-items-start gap-1 md:col-start-3 lg:col-span-1 lg:col-start-auto">
        <span aria-hidden="true" className="text-caption text-muted-foreground lg:hidden">비상금 계산</span>
        <Pick label={`${name} 비상금 계산`} options={CASH_CHOICES} value={cash} disabled={disabled} onChange={(value) => { if (value !== cash) onSave(asset, { is_cash_equivalent: value === 'automatic' ? null : value === 'include' }) }} />
        <span className={cn('text-caption', asset.cash_equivalent_effective == null || asset.cash_equivalent_basis === 'immediate_with_manual_exclusion' ? 'text-warn' : 'text-muted-foreground')}>
          {asset.cash_equivalent_effective == null ? '! ' : ''}{cashDecisionText(asset)}
        </span>
      </div>
    </li>
  )
}

export function AssetMetaPage() {
  const hasWrite = useWriteAccess()
  const snapshots = useAssetSnapshots()
  const selection = useSelectedInvestments()
  const current = selection.error ? undefined : selection.data
  const apiAccounts = current?.accounts.filter((account) => account.effective_source === 'toss_securities_api') ?? []
  const fallbackAccounts = current?.accounts.filter((account) => account.fallback_reason) ?? []
  const patch = usePatchAssetLiquidity()
  const bulk = usePatchTossGroupLiquidity()
  const disabled = !hasWrite || patch.isPending || bulk.isPending
  const [expanded, setExpanded] = useState(false)
  // 지금 쓰는 투자 자료가 표 위에 끼어들지 않게 둘을 함께 기다린다.
  const loading = snapshots.isLoading || selection.isLoading

  // asset_items is scoped to the latest asset-side snapshot by the server,
  // which need not coincide with the newest liability date in items.
  const rows = (snapshots.data?.asset_items ?? []).filter((item) => item.side === 'asset').sort((a, b) => Number(undecided(b)) - Number(undecided(a)))
  const date = rows[0]?.snapshot_date ?? null
  const group = snapshots.data?.toss_group
  const memberIds = new Set(group?.asset_ids)
  const members = rows.filter((asset) => asset.snapshot_date === group?.snapshot_date && memberIds.has(asset.id))
  const grouped = group && members.length > 0 && members.length === group.asset_ids.length

  // The API owns current valuations, while writes still target the original snapshot IDs.
  const snapshotOnly = new Set(apiAccounts.flatMap((account) => account.replaced_asset_ids ?? []))
  if (apiAccounts.length && grouped) for (const id of memberIds) snapshotOnly.add(id)
  const records = rows.filter((asset) => snapshotOnly.has(asset.id))
  const missingTiers = records.filter((asset) => !displayTier(asset.liquidity_tier)).length
  const noTier = rows.filter((asset) => !displayTier(asset.liquidity_tier)).length
  const noCash = rows.filter((asset) => asset.cash_equivalent_effective == null)

  async function save(asset: AssetSnapshotItemResponse, data: AssetLiquidityPatchRequest) {
    if (disabled) return
    try {
      await patch.mutateAsync({ id: asset.id, data })
      toast.success('저장했습니다', { description: assetName(asset) })
    } catch (error) { toast.error('저장하지 못했습니다', { description: writeErrorMessage(error) }) }
  }

  const row = (asset: AssetSnapshotItemResponse, locked = false) => <AssetRow key={asset.id} asset={asset} disabled={disabled || locked} onSave={(target, data) => void save(target, data)} />

  function render(asset: AssetSnapshotItemResponse) {
    if (!grouped || !memberIds.has(asset.id)) return row(asset)
    if (asset !== members[0]) return null
    // A revision change must also dismiss any open confirmation for the previous set.
    return <AssetGroupRow key={group.revision} group={group} members={members} disabled={disabled} expanded={expanded} onToggle={() => setExpanded(!expanded)}
      onSave={async (changes) => {
        const { snapshot_date, asset_ids, revision } = group
        const result = await bulk.mutateAsync({ snapshot_date, asset_ids, revision, changes })
        toast.success(`토스증권 ${result.updated_count}종목 설정을 저장했습니다.`)
      }}>
      {(editing) => members.map((item) => row(item, editing))}
    </AssetGroupRow>
  }

  return (
    <>
      <PageHeader title="자산 정보" help="얼마나 빨리 쓸 수 있는지, 비상금으로 셀지 정합니다. 누르면 바로 저장됩니다." />
      <PageBody>
        {noCash.length > NOTICE_LIMIT ? <Notice className="flex items-center gap-2"><CircleAlert aria-hidden="true" className="size-4 shrink-0" />자산 {noCash.length}개를 비상금 계산에 넣을지 정하지 않았습니다. 아래 표에서 정하세요.</Notice>
          : noCash.length > 0 ? <div className="grid gap-2">{noCash.map((asset) => (
            <Notice key={asset.id} className="flex flex-wrap items-center gap-2">
              <CircleAlert aria-hidden="true" className="size-4 shrink-0" /><span className="min-w-0 flex-1 break-words">{assetName(asset)} — 비상금 계산에 넣을지 정하지 않았습니다.</span>
              <Button size="sm" variant="outline" disabled={disabled} aria-label={`${assetName(asset)} 비상금 계산에 넣기`} onClick={() => void save(asset, { is_cash_equivalent: true })}>넣기</Button>
              <Button size="sm" variant="outline" disabled={disabled} aria-label={`${assetName(asset)} 비상금 계산에서 빼기`} onClick={() => void save(asset, { is_cash_equivalent: false })}>빼기</Button>
            </Notice>
          ))}</div> : null}
        {selection.error ? <ErrorState message="지금 쓰는 투자 자료를 확인할 수 없어 저장된 자산 기록만 보입니다." onRetry={() => void selection.refetch()} /> : null}
        {!loading && current && (apiAccounts.length > 0 || fallbackAccounts.length > 0) ? (
          <Section level={3} title="지금 쓰는 투자 자료" description="토스증권은 계좌마다 고른 한 곳의 보유 종목을 씁니다.">
            <Panel className="divide-y divide-ui-border px-4 md:px-[18px]">
              {apiAccounts.map((account) => <TossCurrentHoldings key={account.account_key} account={account} data={current} />)}
              {fallbackAccounts.map((account) => <div key={account.account_key} className="py-3"><InvestmentSourceNotes account={account} /></div>)}
            </Panel>
          </Section>
        ) : null}
        <Section level={3} title="자산" description={snapshots.data ? `${rows.length}개 자산, 쓸 수 있는 때 미정 ${noTier}개, 비상금 계산 보류 ${noCash.length}개` : undefined}
          help="‘쓸 수 있는 때’는 자산 구성에, ‘비상금 계산’은 현금으로 버틸 수 있는 달에 쓰입니다. ‘자동’은 쓸 수 있는 때를 먼저 보고, 없으면 자산 종류와 상품명을 봅니다. 근거가 모자라면 계산에서 뺍니다.">
          {loading ? <RowsSkeleton rows={6} height={67} /> : snapshots.error ? <ErrorState message={loadErrorMessage(snapshots.error)} onRetry={() => void snapshots.refetch()} />
            : rows.length === 0 ? <Panel className="p-5"><EmptyState message="정할 자산이 없습니다." actionLabel="가져오기" actionTo="/records/import" /></Panel> : (
              <Panel>
                <div aria-hidden="true" className={cn(ROW, 'hidden border-b border-ui-border bg-bg-side py-2 text-caption text-muted-foreground md:hidden lg:grid')}>
                  <span>자산</span><span className="text-right">{date ? formatDateKo(date) : ''}</span><span>쓸 수 있는 때</span><span>비상금 계산</span>
                </div>
                <ul aria-label="자산">{rows.filter((asset) => !snapshotOnly.has(asset.id)).map(render)}</ul>
                {records.length > 0 ? (
                  <details className="border-t border-ui-border">
                    <summary className="cursor-pointer px-4 py-3 text-label font-medium md:px-[18px]">토스증권<Gap />뱅크샐러드 기록 설정{missingTiers > 0 ? <span className="text-warn"><Gap />쓸 수 있는 때 미정 {missingTiers}개</span> : null}</summary>
                    <p className="px-4 pb-2 text-caption text-muted-foreground md:px-[18px]">가져온 기록의 설정만 고칩니다. 지금 투자 평가액에는 더하지 않습니다.</p>
                    <ul aria-label="토스증권 뱅크샐러드 기록" className="border-t border-ui-border">{records.map(render)}</ul>
                  </details>
                ) : null}
              </Panel>
            )}
        </Section>
        <LoanTermsSection />
      </PageBody>
    </>
  )
}
