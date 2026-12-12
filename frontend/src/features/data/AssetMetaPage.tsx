import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Field, Select } from '../../ds/Field'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { EM_DASH, formatNetWon } from '../../ds/format'
import { PageHeader } from '../../shell/PageHeader'
import { useAssetSnapshots, usePatchAssetLiquidity, usePatchTossGroupLiquidity } from '../../hooks/useAssets'
import { displayTier } from '../assets/liquidityTier'
import { useSelectedInvestments } from '../../hooks/useSourcePolicy'
import { InvestmentSourceNotes } from '../assets/InvestmentSourceNotes'
import { TossCurrentHoldings } from './TossCurrentHoldings'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { AssetLiquidityPatchRequest, AssetSnapshotItemResponse, LiquidityTier, TossAssetGroup } from '../../types/asset'
import { CashDecision } from '../assets/CashDecision'
import { cashDecisionText } from '../assets/cashDecisionText'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { WorkbenchCard as Card } from '../workbench/WorkbenchCard'

const LIQUIDITY_LABEL: Record<LiquidityTier, string> = {
  immediate: '즉시 사용',
  near_liquid: '단기 현금화',
  illiquid: '비유동',
}

const CASH_LABEL = { automatic: '자동 추정', include: '포함', exclude: '제외' }

interface AssetDraft {
  liquidity_tier: LiquidityTier | ''
  is_cash_equivalent: keyof typeof CASH_LABEL
}

function storedAssetDraft(asset: AssetSnapshotItemResponse): AssetDraft {
  return { liquidity_tier: displayTier(asset.liquidity_tier) ?? '', is_cash_equivalent: asset.is_cash_equivalent == null ? 'automatic' : asset.is_cash_equivalent ? 'include' : 'exclude' }
}

function changedAssetDraft(asset: AssetSnapshotItemResponse, edits: Partial<AssetDraft> = {}): Partial<AssetDraft> {
  const stored = storedAssetDraft(asset)
  const changed = { ...edits }
  if (changed.liquidity_tier === stored.liquidity_tier) delete changed.liquidity_tier
  if (changed.is_cash_equivalent === stored.is_cash_equivalent) delete changed.is_cash_equivalent
  return changed
}

function toPatch(draft: Partial<AssetDraft>): AssetLiquidityPatchRequest {
  const data: AssetLiquidityPatchRequest = {}
  if (draft.liquidity_tier !== undefined) data.liquidity_tier = draft.liquidity_tier || null
  if (draft.is_cash_equivalent !== undefined) data.is_cash_equivalent = draft.is_cash_equivalent === 'automatic' ? null : draft.is_cash_equivalent === 'include'
  return data
}

function missingMetadata(asset: AssetSnapshotItemResponse) {
  return !displayTier(asset.liquidity_tier) || asset.cash_equivalent_effective == null
}

function LiquidityFields({ name, draft, disabled, bulk, onEdit }: {
  name: string
  draft: Partial<AssetDraft>
  disabled: boolean
  bulk?: boolean
  onEdit: (values: Partial<AssetDraft>) => void
}) {
  return <>
    <Field label="유동성 등급">
      <Select aria-label={`${name} 유동성 등급`} disabled={disabled} value={draft.liquidity_tier ?? 'keep'}
        onChange={({ target: { value } }) => onEdit({ liquidity_tier: value === 'keep' ? undefined : value as AssetDraft['liquidity_tier'] })}>
        {bulk && <option value="keep">변경 안 함</option>}
        <option value="">미지정</option>
        {Object.entries(LIQUIDITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select>
    </Field>
    <Field label="현금성" help={<InfoTooltip label={`${name} 현금성`} content="비상금 계산에 반영되는 값입니다. 자동 추정은 유동성 등급을 먼저 보고, 등급이 없으면 자산 종류와 상품명을 확인합니다. 근거가 부족하면 현금성 합계에서 제외합니다." />}>
      <Select aria-label={`${name} 현금성`} disabled={disabled} value={draft.is_cash_equivalent ?? 'keep'}
        onChange={({ target: { value } }) => onEdit({ is_cash_equivalent: value === 'keep' ? undefined : value as AssetDraft['is_cash_equivalent'] })}>
        {bulk && <option value="keep">변경 안 함</option>}
        {Object.entries(CASH_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select>
    </Field>
  </>
}

function TossGroupRow({ group, members, disabled, dirty, expanded, toggleExpanded, onSave, children }: {
  group: TossAssetGroup
  members: AssetSnapshotItemResponse[]
  disabled: boolean
  dirty: boolean
  expanded: boolean
  toggleExpanded: () => void
  onSave: (changes: AssetLiquidityPatchRequest) => Promise<void>
  children: (editing: boolean) => ReactNode
}) {
  const [draft, setDraft] = useState<Partial<AssetDraft> | null>(null)
  const first = storedAssetDraft(members[0])
  const tier = members.every((item) => displayTier(item.liquidity_tier) === displayTier(members[0].liquidity_tier))
    ? first.liquidity_tier ? LIQUIDITY_LABEL[first.liquidity_tier] : '미지정'
    : '혼합'
  const firstDecision = cashDecisionText(members[0])
  const cash = members.every((item) => cashDecisionText(item) === firstDecision) ? firstDecision : '혼합'
  const missing = members.filter((item) => !displayTier(item.liquidity_tier)).length
  const changes = toPatch(draft ?? {})
  const changed = members.some((asset) =>
    (changes.liquidity_tier !== undefined && displayTier(asset.liquidity_tier) !== changes.liquidity_tier) ||
    (changes.is_cash_equivalent !== undefined && asset.is_cash_equivalent !== changes.is_cash_equivalent))
  const canApply = !disabled && !dirty && changed

  async function apply() {
    if (!canApply) return
    try {
      await onSave(changes)
      setDraft(null)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('409')) {
        setDraft(null)
        toast.error('토스증권 내역이 바뀌었습니다. 최신 종목과 설정을 확인한 뒤 다시 선택하세요.')
      } else {
        toast.error('일괄 저장 실패', { description: writeErrorMessage(error) })
      }
    }
  }

  return <div className="space-y-3 py-3 first:pt-0">
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-44 flex-1">
        <div className="flex flex-wrap items-center gap-1.5 text-label font-medium">
          토스증권
          <InfoTooltip label="토스증권 묶음" content="같은 기준일의 뱅크샐러드 자산과 토스증권 투자 내역에서 상품명과 평가액이 하나씩 일치하는 종목입니다." />
          <span className="tnum">{members.length}종목 · {formatNetWon(Number(group.amount))}</span>
          {missing > 0 && <span className="text-micro text-warn">유동성 미지정 {missing}종목</span>}
        </div>
        <div className="text-caption text-text-muted">유동성 {tier} · 현금성 {cash}</div>
      </div>
      <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={toggleExpanded}>{expanded ? '종목 접기' : '종목 펼치기'}</Button>
      {!draft && <Button variant="outline" size="sm" disabled={disabled || dirty} onClick={() => setDraft({})}>일괄 편집</Button>}
    </div>
    {dirty && <p className="text-caption text-warn">종목별 변경을 저장하거나 되돌린 뒤 일괄 편집할 수 있습니다.</p>}
    {draft && <div className="flex flex-wrap items-end gap-3 rounded-md bg-muted p-3">
      <LiquidityFields name="토스증권 일괄" bulk draft={draft} disabled={disabled} onEdit={(values) => setDraft({ ...draft, ...values })} />
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={disabled} onClick={() => setDraft(null)}>취소</Button>
        <AlertDialog>
          <AlertDialogTrigger asChild><Button size="sm" disabled={!canApply}>일괄 저장</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle className="font-semibold">토스증권 {members.length}종목 일괄 변경</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">
              {group.snapshot_date} 기준으로 묶인 모든 종목에 적용합니다.<br />
              유동성 등급 · {draft.liquidity_tier === undefined ? '변경 안 함' : draft.liquidity_tier ? LIQUIDITY_LABEL[draft.liquidity_tier] : '미지정'}<br />
              현금성 · {draft.is_cash_equivalent === undefined ? '변경 안 함' : CASH_LABEL[draft.is_cash_equivalent]}
            </AlertDialogDescription>
            <div className="flex justify-end gap-2">
              <AlertDialogCancel asChild><Button size="sm" variant="outline">취소</Button></AlertDialogCancel>
              <AlertDialogAction asChild><Button size="sm" disabled={!canApply} onClick={() => void apply()}>변경 적용</Button></AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>}
    {expanded && <div className="divide-y divide-border-subtle border-l-2 border-ui-border pl-3">{children(!!draft)}</div>}
  </div>
}

export function AssetMetaPage() {
  const hasWrite = useWriteAccess()
  const snapshots = useAssetSnapshots()
  const selection = useSelectedInvestments()
  const current = selection.error ? undefined : selection.data
  const apiAccounts = current?.accounts.filter((a) => a.effective_source === 'toss_securities_api') ?? []
  const fallbackAccounts = current?.accounts.filter((a) => a.fallback_reason) ?? []
  const patch = usePatchAssetLiquidity()
  const bulk = usePatchTossGroupLiquidity()
  const disabled = !hasWrite || patch.isPending || bulk.isPending
  const [expanded, setExpanded] = useState(false)
  const [drafts, setDrafts] = useState<Record<number, Partial<AssetDraft>>>({})

  // asset_items is scoped to the latest asset-side snapshot by the server,
  // which need not coincide with the newest liability date in items.
  const assetRows = (snapshots.data?.asset_items ?? [])
    .filter((item) => item.side === 'asset')
    .sort((a, b) => Number(missingMetadata(b)) - Number(missingMetadata(a)))
  const snapshotDate = assetRows[0]?.snapshot_date ?? null
  const group = snapshots.data?.toss_group
  const memberIds = new Set(group?.asset_ids)
  const members = assetRows.filter((asset) => asset.snapshot_date === group?.snapshot_date && memberIds.has(asset.id))
  const grouped = group && members.length > 0 && members.length === group.asset_ids.length

  // The API owns current valuations, while writes still target the original snapshot IDs.
  const snapshotOnly = new Set(apiAccounts.flatMap((account) => account.replaced_asset_ids ?? []))
  if (apiAccounts.length && grouped) for (const id of memberIds) snapshotOnly.add(id)

  const records = assetRows.filter((asset) => snapshotOnly.has(asset.id))
  const missingTiers = records.filter((asset) => !displayTier(asset.liquidity_tier)).length

  function editDraft(asset: AssetSnapshotItemResponse, values: Partial<AssetDraft>) {
    setDrafts((current) => {
      const changed = changedAssetDraft(asset, { ...current[asset.id], ...values })
      const next = { ...current }
      if (Object.keys(changed).length > 0) next[asset.id] = changed
      else delete next[asset.id]
      return next
    })
  }

  async function save(asset: AssetSnapshotItemResponse) {
    if (disabled) return
    const draft = changedAssetDraft(asset, drafts[asset.id])
    if (Object.keys(draft).length === 0) return
    try {
      await patch.mutateAsync({ id: asset.id, data: toPatch(draft) })
      setDrafts((current) => { const next = { ...current }; delete next[asset.id]; return next })
      toast.success('자산 유동성 저장 완료', { description: asset.product_name || asset.category })
    } catch (error) {
      toast.error('저장 실패', { description: writeErrorMessage(error) })
    }
  }

  function assetRow(asset: AssetSnapshotItemResponse, editingGroup = false) {
    const changes = changedAssetDraft(asset, drafts[asset.id])
    const draft = { ...storedAssetDraft(asset), ...changes }
    return (
      <div key={asset.id} role="group" aria-label={asset.product_name || asset.category} className="flex flex-wrap items-end gap-3 py-3 first:pt-0">
        <div className="min-w-44 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 break-all text-label text-text-primary">
            {asset.product_name || asset.category || `자산 ${asset.id}`}
            {!displayTier(asset.liquidity_tier) ? <span className="text-micro text-warn">유동성 미지정</span> : null}
          </div>
          <div className="tnum text-caption text-text-muted">
            {[asset.category, asset.amount ? formatNetWon(parseFloat(asset.amount)) : null].filter(Boolean).join(' · ') || EM_DASH}
          </div>
          <CashDecision asset={asset} editing={Object.keys(changes).length > 0} />
        </div>
        <LiquidityFields name={asset.product_name} disabled={disabled || editingGroup} draft={draft} onEdit={(values) => editDraft(asset, values)} />
        <Button disabled={disabled || editingGroup || Object.keys(changes).length === 0} onClick={() => void save(asset)}>저장</Button>
      </div>
    )
  }

  function renderSnapshot(asset: AssetSnapshotItemResponse) {
    if (!grouped || !memberIds.has(asset.id)) return assetRow(asset)
    if (asset !== members[0]) return null
    // A revision change must also dismiss any open confirmation for the previous set.
    return <TossGroupRow key={group.revision} group={group} members={members} disabled={disabled}
      expanded={expanded} toggleExpanded={() => setExpanded(!expanded)}
      dirty={members.some((item) => Object.keys(changedAssetDraft(item, drafts[item.id])).length > 0)}
      onSave={async (changes) => {
        const { snapshot_date, asset_ids, revision } = group
        const result = await bulk.mutateAsync({ snapshot_date, asset_ids, revision, changes })
        setDrafts((current) => {
          const next = { ...current }
          for (const id of asset_ids) delete next[id]
          return next
        })
        toast.success(`토스증권 ${result.updated_count}종목 설정을 저장했습니다.`)
      }}>
      {(editing) => members.map((item) => assetRow(item, editing))}
    </TossGroupRow>
  }

  return (
    <>
      <PageHeader
        title="작업대 · 자산 메타"
        meta={snapshotDate ? <span className="tnum rounded-sm border border-border bg-bg-inset px-2 py-0.5">기준일 {snapshotDate}</span> : undefined}
      />

      {selection.isLoading && <ListSkeleton rows={1} />}
      {selection.error && <ErrorState message="투자 소스를 확인할 수 없어 저장된 자산 기록만 표시합니다." onRetry={() => void selection.refetch()} />}
      {current && !selection.error && (apiAccounts.length > 0 || fallbackAccounts.length > 0) && (
        <Card className="mb-4" title="현재 투자 소스" meta="토스증권은 계좌별로 선택한 한 곳의 보유 종목을 표시합니다.">
          {apiAccounts.map((account) => <TossCurrentHoldings key={account.account_key} account={account} data={current} />)}
          {fallbackAccounts.map((account) => <InvestmentSourceNotes key={account.account_key} account={account} />)}
        </Card>
      )}
      <Card title={apiAccounts.length ? '스냅샷 유동성 설정' : '자산 유동성 설정'} summary={snapshots.data ? `${assetRows.length}개 자산 · 유동성 미지정 ${assetRows.filter((item) => !displayTier(item.liquidity_tier)).length}개 · 현금성 판단 보류 ${assetRows.filter((item) => item.cash_equivalent_effective == null).length}개` : undefined} meta="최신 자산 스냅샷 기준">
        {snapshots.isLoading ? <ListSkeleton rows={5} /> :
         snapshots.error ? <ErrorState message={loadErrorMessage(snapshots.error)} onRetry={() => void snapshots.refetch()} /> :
         assetRows.length > 0 ? (
          <div className="divide-y divide-border-subtle">
            {assetRows.filter((asset) => !snapshotOnly.has(asset.id)).map(renderSnapshot)}
            {records.length > 0 && (
              <details className="py-3">
                <summary className="cursor-pointer text-label font-medium">토스증권 · 뱅샐 기록 설정{missingTiers > 0 && <span className="text-warn"> · 유동성 미지정 {missingTiers}개</span>}</summary>
                <p className="my-2 text-caption text-muted-foreground">스냅샷의 유동성·현금성만 편집합니다. 현재 투자 평가액에는 합산하지 않습니다.</p>
                {records.map(renderSnapshot)}
              </details>
            )}
          </div>
        ) : <EmptyState message="최신 자산 설정 대상이 없습니다" actionLabel="가져오기" actionTo="/data/import" />}
      </Card>
    </>
  )
}
