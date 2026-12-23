import { Banknote, Building2, Landmark, TrendingUp, Umbrella, Wallet, type LucideIcon } from 'lucide-react'
import type { AssetSnapshotItemResponse, LiquidityTier } from '../../types/asset'

export const TIER_CHOICES: ReadonlyArray<{ value: LiquidityTier; label: string; title: string }> = [
  { value: 'immediate', label: '바로', title: '즉시 사용' },
  { value: 'near_liquid', label: '며칠 안', title: '단기 현금화' },
  { value: 'illiquid', label: '묶임', title: '비유동' },
]
/** 정한 값을 지우는 선택까지 넣은 목록 */
export const TIER_PICKS: ReadonlyArray<{ value: LiquidityTier | 'none'; label: string; title?: string }> = [{ value: 'none', label: '미정' }, ...TIER_CHOICES]
export type CashChoice = 'automatic' | 'include' | 'exclude'
export const CASH_CHOICES: ReadonlyArray<{ value: CashChoice; label: string }> = [
  { value: 'automatic', label: '자동' }, { value: 'include', label: '넣기' }, { value: 'exclude', label: '빼기' },
]

export const tierLabel = (tier: LiquidityTier | null) => TIER_CHOICES.find((choice) => choice.value === tier)?.label ?? '미정'
export const cashChoice = (asset: AssetSnapshotItemResponse): CashChoice => asset.is_cash_equivalent == null ? 'automatic' : asset.is_cash_equivalent ? 'include' : 'exclude'
export const assetName = (asset: AssetSnapshotItemResponse) => asset.product_name || asset.category || `자산 ${asset.id}`

export function assetIcon(asset: AssetSnapshotItemResponse): LucideIcon {
  const text = `${asset.category} ${asset.product_name}`
  if (/연금|보험/.test(text)) return Umbrella
  if (/부동산|보증금|전세/.test(text)) return Building2
  if (/투자|펀드|주식|증권|채권/.test(text)) return TrendingUp
  if (/현금/.test(text)) return Banknote
  if (/예금|적금|저축/.test(text)) return Landmark
  return Wallet
}
