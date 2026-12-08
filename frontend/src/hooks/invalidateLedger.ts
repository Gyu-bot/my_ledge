import type { QueryClient, QueryKey } from '@tanstack/react-query'

const SPENDING_READS = [['spending-reference'], ['spending-limits']] as const
const METRIC_READS = [['metrics'], ['read'], ['canonical-views']] as const
const ASSET_READS = [
  ...METRIC_READS, ['net-worth'], ['spending-reference'], ['assets'], ['analytics'], ['transactions'],
] as const
const NATURE_READS = [
  ...METRIC_READS, ...SPENDING_READS, ['nature'], ['transactions'], ['analytics'],
  ['transfer-purposes'], ['one-off-events'],
] as const
const TRANSACTION_READS = [...NATURE_READS, ['assets'], ['net-worth']] as const

const SCOPED_KEYS = {
  assets: ASSET_READS,
  settings: [['settings'], ...ASSET_READS],
  // The editor caches its own PATCH response, so only refresh dependent reads.
  incomeExpectations: ASSET_READS,
  oneOff: [...METRIC_READS, ...SPENDING_READS, ['one-off-events'], ['transactions'], ['nature']],
  nature: NATURE_READS,
  transactions: TRANSACTION_READS,
  autoClassification: [...TRANSACTION_READS, ['settings']],
  spendingLimits: SPENDING_READS,
  purchaseReview: [['analytics', 'purchaseGateCandidates'], ['read', 'review-items']],
  tossSync: [['integrations', 'toss', 'status'], ['assets']],
} as const satisfies Record<string, readonly QueryKey[]>

/** Invalidate prefixes so every cached filter or period for a dependent read is refreshed. */
export async function invalidateLedger(client: QueryClient, scope: 'full' | keyof typeof SCOPED_KEYS): Promise<void> {
  if (scope === 'full') {
    // Upload, apply, reset and rollback can affect reads across the whole ledger.
    await client.invalidateQueries()
    return
  }
  await Promise.all(SCOPED_KEYS[scope].map((queryKey) => client.invalidateQueries({ queryKey })))
}
