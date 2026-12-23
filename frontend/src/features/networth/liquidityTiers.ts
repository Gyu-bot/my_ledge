import type { LiquidityTier } from '../../types/asset'

export const TIERS: ReadonlyArray<{ value: LiquidityTier; label: string }> = [
  { value: 'immediate', label: '즉시 사용' },
  { value: 'near_liquid', label: '단기 현금화' },
  { value: 'illiquid', label: '비유동' },
]
