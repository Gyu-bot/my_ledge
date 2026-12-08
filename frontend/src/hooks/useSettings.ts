import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateLedger } from './invalidateLedger'
import { settingsApi } from '../api/settings'
import type { AnalyticsSettingsPatchRequest } from '../types/settings'

export function useAnalyticsSettings() {
  return useQuery({ queryKey: ['settings', 'analytics'], queryFn: settingsApi.analytics })
}

export function usePatchAnalyticsSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: AnalyticsSettingsPatchRequest) => settingsApi.patchAnalytics(data),
    onSuccess: () => invalidateLedger(qc, 'settings'),
  })
}
