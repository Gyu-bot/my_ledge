import { displayTier } from '../assets/liquidityTier'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button'
import { NativeSelect } from '../../components/ui/select'
import { formatNetWon, formatWonCompact } from '../../ds/format'
import { EmptyState } from '../../ds/States'
import { usePatchAssetLiquidity } from '../../hooks/useAssets'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { AssetLiquidityPatchRequest, AssetSnapshotItemResponse, LiquidityTier } from '../../types/asset'
import { CashDecision } from '../assets/CashDecision'
import { writeErrorMessage } from '../analysis/text'
import { NetWorthCard } from './NetWorthCard'

const TIERS: ReadonlyArray<{ value: LiquidityTier; label: string }> = [
  { value: 'immediate', label: '즉시 사용' },
  { value: 'near_liquid', label: '단기 현금화' },
  { value: 'illiquid', label: '비유동' },
]

function cashValue(value: boolean | null) {
  return value == null ? 'automatic' : value ? 'include' : 'exclude'
}

function AssetRow({ asset, hasWrite }: { asset: AssetSnapshotItemResponse; hasWrite: boolean }) {
  const patch = usePatchAssetLiquidity()
  const [draft, setDraft] = useState<AssetLiquidityPatchRequest>({})
  const name = asset.product_name || asset.category || `자산 ${asset.id}`
  const tier = draft.liquidity_tier === undefined ? displayTier(asset.liquidity_tier) : draft.liquidity_tier
  const cash = draft.is_cash_equivalent === undefined ? asset.is_cash_equivalent : draft.is_cash_equivalent
  const changed = tier !== displayTier(asset.liquidity_tier) || cash !== asset.is_cash_equivalent
  const disabled = !hasWrite || patch.isPending

  async function save() {
    if (disabled || !changed) return
    try {
      await patch.mutateAsync({
        id: asset.id,
        data: {
          ...(tier !== displayTier(asset.liquidity_tier) ? { liquidity_tier: tier } : {}),
          ...(cash !== asset.is_cash_equivalent ? { is_cash_equivalent: cash } : {}),
        },
      })
      setDraft({})
      toast.success('자산 유동성을 저장했습니다.', { description: name })
    } catch (error) {
      toast.error('자산 유동성을 저장하지 못했습니다.', { description: writeErrorMessage(error) })
    }
  }

  return (
    <li className="grid min-w-0 gap-2 py-2 first:pt-0">
      <div className="min-w-0">
        <p className="break-words text-label font-medium">{name}</p>
        <p className="break-words text-caption text-muted-foreground">{asset.category} · {formatNetWon(Number(asset.amount))}</p>
        <CashDecision asset={asset} editing={changed} />
      </div>
      <div className="grid min-w-0 grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="flex min-w-0 flex-col gap-1 text-caption text-muted-foreground">
          유동성 등급
          <NativeSelect aria-label={`${name} 유동성 등급`} value={tier ?? ''} disabled={disabled} onChange={(event) => {
            const value = TIERS.find((item) => item.value === event.target.value)?.value ?? null
            setDraft((current) => ({ ...current, liquidity_tier: value }))
          }}>
            <option value="">미지정</option>
            {TIERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </NativeSelect>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-caption text-muted-foreground">
          현금성 자산
          <NativeSelect aria-label={`${name} 현금성 자산`} value={cashValue(cash)} disabled={disabled} onChange={(event) => {
            const value = event.target.value
            setDraft((current) => ({ ...current, is_cash_equivalent: value === 'automatic' ? null : value === 'include' }))
          }}>
            <option value="automatic">자동 판단</option>
            <option value="include">포함</option>
            <option value="exclude">제외</option>
          </NativeSelect>
        </label>
        <Button size="sm" variant="outline" className="w-fit" aria-label={`${name} 유동성 저장`} disabled={disabled || !changed} onClick={() => void save()}>
          {patch.isPending ? '저장 중' : '저장'}
        </Button>
      </div>
    </li>
  )
}

export function AssetLiquidityPanel({ rows, date }: { rows: AssetSnapshotItemResponse[]; date: string | null }) {
  const hasWrite = useWriteAccess()
  const unassigned = rows.filter((row) => displayTier(row.liquidity_tier) == null).length
  return (
    <NetWorthCard title="유동성 등급별 자산" summary={date ? `자산 스냅샷 ${date}` : '자산 스냅샷 없음'} meta="사람이 정한 등급 기준" action={
      <Link to="/cleanup/assets" className="inline-flex items-center gap-1 text-caption font-medium text-transfer hover:underline">
        자산 메타 화면 <ArrowRight className="size-3" />
      </Link>
    }>
      {rows.length === 0 ? <EmptyState message="유동성을 정할 자산이 없습니다." /> : <>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {TIERS.map(({ value, label }) => (
            <div key={value} className="min-w-0 rounded-md bg-muted p-2">
              <dt className="text-caption text-muted-foreground">{label}</dt>
              <dd className="tnum break-words text-sm font-semibold">{formatWonCompact(rows.reduce((total, row) => displayTier(row.liquidity_tier) === value ? total + Number(row.amount) : total, 0))}</dd>
            </div>
          ))}
          <div className="min-w-0 rounded-md bg-muted p-2">
            <dt className="text-caption text-muted-foreground">등급 미지정</dt>
            <dd className="tnum text-sm font-semibold">{unassigned}건</dd>
          </div>
        </dl>
        <details className="mt-3 rounded-md border border-ui-border p-2">
          <summary className="cursor-pointer text-label font-medium">자산별 유동성 {hasWrite ? '편집' : '보기'} · {rows.length}건</summary>
          {!hasWrite ? <p className="mt-2 text-caption text-muted-foreground">읽기 전용 모드입니다. 자산 설정을 변경할 수 없습니다.</p> : null}
          <ul className="mt-2 divide-y divide-ui-border" aria-label="자산별 유동성">
            {rows.map((asset) => <AssetRow key={asset.id} asset={asset} hasWrite={hasWrite} />)}
          </ul>
        </details>
      </>}
    </NetWorthCard>
  )
}
