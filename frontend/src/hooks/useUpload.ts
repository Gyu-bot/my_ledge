import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { invalidateLedger } from './invalidateLedger'
import { uploadApi } from '../api/upload'
import type { DataResetScope, UploadApplySelection } from '../types/upload'

export function useUploadLogs(limit = 10) {
  return useQuery({
    queryKey: ['upload', 'logs', limit],
    queryFn: () => uploadApi.logs(limit),
  })
}

export function useRollbackPoints() {
  return useQuery({
    queryKey: ['upload', 'rollback-points'],
    queryFn: uploadApi.rollbackPoints,
  })
}

export function useRollbackUpload() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ uploadId, acceptChanges }: { uploadId: number; acceptChanges: boolean }) =>
      uploadApi.rollback(uploadId, acceptChanges),
    onSuccess: () => invalidateLedger(qc, 'full'),
  })
}

export function useUploadFile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ file, snapshotDate }: { file: File; snapshotDate: string }) =>
      uploadApi.upload(file, snapshotDate),
    onSuccess: () => invalidateLedger(qc, 'full'),
  })
}

export function useUploadPreview() {
  return useMutation({
    mutationFn: ({ file, snapshotDate }: { file: File; snapshotDate: string }) =>
      uploadApi.preview(file, snapshotDate),
  })
}

export function useApplyUploadPreview() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      file,
      snapshotDate,
      selections,
    }: {
      file: File
      snapshotDate: string
      selections: readonly UploadApplySelection[]
    }) => uploadApi.apply(file, snapshotDate, selections),
    onSuccess: () => invalidateLedger(qc, 'full'),
  })
}

export function useResetData() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (scope: DataResetScope) => uploadApi.reset(scope),
    onSuccess: () => invalidateLedger(qc, 'full'),
  })
}
