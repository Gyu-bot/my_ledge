import type { PropsWithChildren } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { metricsApi } from '../../api/metrics'
import { useReviewItems } from '../../hooks/useMetrics'

vi.mock('../../api/metrics', () => ({ metricsApi: { reviewItems: vi.fn().mockResolvedValue({ data: { groups: [], items: [] } }) } }))

it('분류별 카드에 그 달의 거래가 모두 담기도록 500건까지 묻는다', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const { result } = renderHook(() => useReviewItems('2026-07'), { wrapper })
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  expect(metricsApi.reviewItems).toHaveBeenCalledWith({ period: '2026-07', limit: 500 })
})
