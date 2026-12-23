import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateLedger } from './invalidateLedger'
import { spendingLimitsApi } from '../api/spendingLimits'

export function useSpendingReference(period: string) {
  return useQuery({ queryKey: ['spending-reference', period], queryFn: () => spendingLimitsApi.reference(period) })
}
/** 여러 달을 한꺼번에 본다. 달마다 한 달짜리 조회와 같은 저장분을 쓴다. */
export function useSpendingReferences(periods: string[]) {
  return useQueries({
    queries: periods.map((period) => ({ queryKey: ['spending-reference', period], queryFn: () => spendingLimitsApi.reference(period) })),
  })
}
export function useSpendingLimitHistory() {
  return useQuery({ queryKey: ['spending-limits'], queryFn: () => spendingLimitsApi.history() })
}
export function useCreateSpendingLimit() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: spendingLimitsApi.create,
    onSuccess: () => invalidateLedger(client, 'spendingLimits'),
  })
}
