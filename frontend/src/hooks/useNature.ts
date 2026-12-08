import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { natureApi } from '../api/nature'
import { invalidateLedger } from './invalidateLedger'
import type {
  AdjustabilityValue,
  MembershipAction,
  CategoryAdjustabilityDefaultRequest,
  RecurringCommitmentCreateRequest,
  RecurringCommitmentMergeRequest,
  RecurringCommitmentUpdateRequest,
  RecurringRenamedCandidateReview,
  TransactionMembershipRequest,
  TransferPurposeRuleCreateRequest,
  TransferPurposeRuleUpdateRequest,
  TransferPurposeValue,
} from '../types/nature'

export function useCategoryDefaults() {
  return useQuery({ queryKey: ['nature', 'category-defaults'], queryFn: () => natureApi.categoryDefaults() })
}

export function useSetCategoryDefault() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: CategoryAdjustabilityDefaultRequest) => natureApi.setCategoryDefault(data),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useDeleteCategoryDefault() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => natureApi.deleteCategoryDefault(id),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useRecurringCommitments(enabled = true) {
  return useQuery({ queryKey: ['nature', 'recurring-commitments'], queryFn: () => natureApi.commitments(), enabled })
}

export function useRecurringCommitmentMembers(id: number) {
  return useQuery({
    queryKey: ['nature', 'recurring-commitments', id, 'members'],
    queryFn: () => natureApi.commitmentMembers(id),
  })
}

export function useEditCommitmentMembers() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, action, transactionIds }: { id: number; action: MembershipAction; transactionIds: number[] }) =>
      natureApi.editCommitmentMembers(id, action, transactionIds),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useRecurringRenamedCandidates(includeDismissed: boolean) {
  return useQuery({
    queryKey: ['nature', 'recurring-commitments', 'renamed-candidates', includeDismissed],
    queryFn: () => natureApi.renamedCandidates(includeDismissed),
    placeholderData: keepPreviousData,
  })
}

export function useReviewRecurringRenamedCandidate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ key, data }: { key: string; data: RecurringRenamedCandidateReview }) =>
      natureApi.reviewRenamedCandidate(key, data),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useSetTransactionMembership() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: TransactionMembershipRequest }) =>
      natureApi.setTransactionMembership(id, data),
    onSuccess: () => { void invalidateLedger(qc, 'nature') },
  })
}

export function useCreateRecurringCommitment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: RecurringCommitmentCreateRequest) => natureApi.createCommitment(data),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useUpdateRecurringCommitment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: RecurringCommitmentUpdateRequest }) => natureApi.updateCommitment(id, data),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useEndRecurringCommitment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, endDate }: { id: number; endDate: string }) => natureApi.endCommitment(id, endDate),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useDeleteRecurringCommitment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => natureApi.deleteCommitment(id),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useTransactionNature(id: number | null, enabled = true) {
  return useQuery({
    queryKey: ['nature', 'transaction', id],
    queryFn: () => natureApi.transaction(id as number),
    enabled: id !== null && enabled,
  })
}

export function useTransferPurposeDetail(id: number | null, enabled = true) {
  return useQuery({
    queryKey: ['transfer-purposes', 'detail', id],
    queryFn: () => natureApi.transferPurpose(id as number),
    enabled: id !== null && enabled,
  })
}

export function useSetTransactionAdjustability(backgroundRefresh = false) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, value }: { id: number; value: AdjustabilityValue | null }) =>
      value === null ? natureApi.clearTransactionAdjustability(id) : natureApi.setTransactionAdjustability(id, value),
    onSuccess: () => {
      const refresh = invalidateLedger(qc, 'nature')
      return backgroundRefresh ? undefined : refresh
    },
  })
}

export function useSetTransferPurpose(backgroundRefresh = false) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, value }: { id: number; value: TransferPurposeValue | null }) =>
      value === null ? natureApi.clearTransferPurpose(id) : natureApi.setTransferPurpose(id, value),
    onSuccess: () => {
      const refresh = invalidateLedger(qc, 'nature')
      return backgroundRefresh ? undefined : refresh
    },
  })
}

export function useTransferPurposeRules() {
  return useQuery({ queryKey: ['transfer-purposes', 'rules'], queryFn: () => natureApi.transferRules() })
}

export function useCreateTransferPurposeRule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: TransferPurposeRuleCreateRequest) => natureApi.createTransferRule(data),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useUpdateTransferPurposeRule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: TransferPurposeRuleUpdateRequest }) => natureApi.updateTransferRule(id, data),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useDeleteTransferPurposeRule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => natureApi.deleteTransferRule(id),
    onSuccess: () => invalidateLedger(qc, 'nature'),
  })
}

export function useMergeRecurringCommitments() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (data: RecurringCommitmentMergeRequest) => natureApi.mergeCommitments(data), onSuccess: () => invalidateLedger(qc, 'nature') })
}

export function useBulkDeleteRecurringCommitments() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (ids: number[]) => natureApi.bulkDeleteCommitments(ids), onSuccess: () => invalidateLedger(qc, 'nature') })
}

export function useBulkSetAdjustability() {
  const client = useQueryClient()
  return useMutation({ mutationFn: natureApi.bulkSetAdjustability, onSuccess: () => { void invalidateLedger(client, 'nature') } })
}

export function useBulkSetTransferPurpose() {
  const client = useQueryClient()
  return useMutation({ mutationFn: natureApi.bulkSetTransferPurpose, onSuccess: () => { void invalidateLedger(client, 'nature') } })
}
