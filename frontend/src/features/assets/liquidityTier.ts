import type { LiquidityTier } from '../../types/asset'

/** Historical tiers are displayed using the current vocabulary. Only edits write a tier. */
export function displayTier(value: string | null): LiquidityTier | null {
  switch (value) {
    case 'cash':
    case 'cash_equivalent':
    case 'immediate': return 'immediate'
    case 'locked':
    case 'illiquid': return 'illiquid'
    case 'near_liquid': return 'near_liquid'
    default: return null
  }
}
