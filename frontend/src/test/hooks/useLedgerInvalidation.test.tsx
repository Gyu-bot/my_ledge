import type { PropsWithChildren } from 'react'
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useBulkSetAdjustability, useBulkSetTransferPurpose } from '../../hooks/useNature'
import { useUpdateTransaction } from '../../hooks/useTransactions'
import { usePatchAnalyticsSettings } from '../../hooks/useSettings'
import { useApplyUploadPreview, useResetData, useRollbackUpload, useUploadFile, useUploadPreview } from '../../hooks/useUpload'

vi.mock('../../api/upload', () => ({
  uploadApi: {
    upload: vi.fn().mockResolvedValue({}),
    preview: vi.fn().mockResolvedValue({}),
    apply: vi.fn().mockResolvedValue({}),
    reset: vi.fn().mockResolvedValue({}),
    rollback: vi.fn().mockResolvedValue({}),
  },
}))
vi.mock('../../api/transactions', () => ({
  transactionApi: { update: vi.fn().mockResolvedValue({}) },
}))
vi.mock('../../api/nature', () => ({
  natureApi: {
    bulkSetAdjustability: vi.fn().mockResolvedValue({ changed_count: 2 }),
    bulkSetTransferPurpose: vi.fn().mockResolvedValue({ changed_count: 2 }),
  },
}))
vi.mock('../../api/settings', () => ({
  settingsApi: { patchAnalytics: vi.fn().mockResolvedValue({}) },
}))

const refreshedKeys = [
  ['read', 'data-status'], ['read', 'hygiene-summary'], ['metrics', 'data-status'], ['read', 'month-projection', { period: '2026-07' }], ['spending-reference', '2026-07'],
] as const
const ledgerKeys = [
  ...refreshedKeys, ['metrics', 'spend-cube', { period: '2026-07' }], ['net-worth', 'intervals'],
  ['canonical-views', 'month-projection', 'accuracy'], ['spending-limits', 'history'],
  ['transfer-purposes', 'rules'], ['nature', 'category-defaults'], ['upload', 'logs', 10],
  ['upload', 'rollback-points'], ['transactions', 'list', { page: 1 }], ['one-off-events', 'list'],
  ['assets', 'snapshots'], ['analytics', 'cashflow', { months: 6 }], ['profile'],
] as const

function createHarness() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  })
  function Wrapper({ children }: PropsWithChildren) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
  return { client, Wrapper }
}

function seedLedger(client: QueryClient) {
  for (const key of ledgerKeys) client.setQueryData(key, { revision: 1 })
}

function useUploadActions() {
  const upload = useUploadFile()
  const preview = useUploadPreview()
  const apply = useApplyUploadPreview()
  const reset = useResetData()
  const rollback = useRollbackUpload()
  const file = new File(['synthetic'], 'synthetic.xlsx')
  const snapshotDate = '2026-07-31'
  return {
    upload: () => upload.mutateAsync({ file, snapshotDate }),
    preview: () => preview.mutateAsync({ file, snapshotDate }),
    apply: () => apply.mutateAsync({ file, snapshotDate, selections: [] }),
    reset: () => reset.mutateAsync('transactions_and_snapshots'),
    rollback: () => rollback.mutateAsync({ uploadId: 1, acceptChanges: true }),
  }
}

describe('ledger mutation cache invalidation', () => {
  it.each(['upload', 'apply', 'reset', 'rollback'] as const)('%s 후 원장과 파생 조회를 모두 무효화한다', async (action) => {
    const { client, Wrapper } = createHarness()
    seedLedger(client)
    const { result } = renderHook(useUploadActions, { wrapper: Wrapper })
    await act(async () => { await result.current[action]() })
    for (const key of ledgerKeys) expect(client.getQueryState(key)?.isInvalidated, key.join('/')).toBe(true)
    client.clear()
  })

  it.each(['adjustability', 'purpose', 'category'] as const)('%s 저장 성공 후 상태바와 홈 정리 목록, 미분류 거래를 다시 읽는다', async (action) => {
    const { client, Wrapper } = createHarness()
    seedLedger(client)
    const filtered = ['transactions', 'list', { page: 1, uncategorized_major: true }]
    client.setQueryData(filtered, { revision: 1 })
    const liveKeys = [['read', 'data-status'], ['read', 'hygiene-summary'], filtered]
    const subscribers = liveKeys.map((queryKey) => new QueryObserver(client, {
      queryKey, queryFn: async () => ({ revision: 2 }),
    }).subscribe(() => undefined))
    try {
      const { result } = renderHook(() => ({
        adjustability: useBulkSetAdjustability(), purpose: useBulkSetTransferPurpose(), category: useUpdateTransaction(),
      }), { wrapper: Wrapper })
      await act(async () => {
        if (action === 'adjustability') await result.current.adjustability.mutateAsync({ transaction_ids: [1, 2], adjustability: 'protected' })
        else if (action === 'category') await result.current.category.mutateAsync({ id: 1, data: { category_major_user: '식비' } })
        else await result.current.purpose.mutateAsync({ transaction_ids: [1, 2], purpose: 'savings' })
      })
      for (const key of liveKeys) expect(client.getQueryData(key)).toEqual({ revision: 2 })
    } finally {
      subscribers.forEach((unsubscribe) => unsubscribe())
      client.clear()
    }
  })

  it('미리보기만 한 경우에는 원장 조회를 무효화하지 않는다', async () => {
    const { client, Wrapper } = createHarness()
    seedLedger(client)
    const { result } = renderHook(useUploadActions, { wrapper: Wrapper })
    await act(async () => { await result.current.preview() })
    for (const key of ledgerKeys) expect(client.getQueryState(key)?.isInvalidated, key.join('/')).toBe(false)
    client.clear()
  })

  it('분석 설정 저장 후 마운트된 파생 조회를 다시 읽고 비활성 조회는 stale로 표시한다', async () => {
    const { client, Wrapper } = createHarness()
    seedLedger(client)
    client.setQueryData(['settings', 'analytics'], { revision: 1 })
    const subscribers = refreshedKeys.map((queryKey) => new QueryObserver(client, {
      queryKey, queryFn: async () => ({ revision: 2 }),
    }).subscribe(() => undefined))
    try {
      const { result } = renderHook(usePatchAnalyticsSettings, { wrapper: Wrapper })
      await act(async () => { await result.current.mutateAsync({ comparison: { baseline_start_date: '2026-02-01' } }) })
      for (const key of refreshedKeys) expect(client.getQueryData(key), key.join('/')).toEqual({ revision: 2 })
      for (const key of [
        ['settings', 'analytics'], ['net-worth', 'intervals'], ['canonical-views', 'month-projection', 'accuracy'],
        ['assets', 'snapshots'], ['analytics', 'cashflow', { months: 6 }], ['transactions', 'list', { page: 1 }],
      ]) {
        expect(client.getQueryState(key)?.isInvalidated, key.join('/')).toBe(true)
      }
      expect(client.getQueryState(['profile'])?.isInvalidated).toBe(false)
    } finally {
      subscribers.forEach((unsubscribe) => unsubscribe())
      client.clear()
    }
  })
})
