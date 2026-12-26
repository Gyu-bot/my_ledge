import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { transactionApi } from '../api/transactions'
import { invalidateLedger } from './invalidateLedger'
import type {
  LoanSuggestionAcceptRequest,
  InstallmentCandidateCreateRequest,
  InstallmentCompletionReviewRequest,
  InstallmentSuggestionAcceptRequest,
  TransactionListParams,
  TransactionTypeValue,
  TransactionUpdateRequest,
  TransactionBulkUpdateRequest,
  TransactionBulkMutationRequest,
  LoanAccountsParams,
  LoanCandidateReviewPatchRequest,
  LoanAccountMetadataUpdateRequest,
  LoanTransactionLinkBulkRequest,
  LoanTransactionMappingParams,
  InstallmentPlanCreateRequest,
  InstallmentPlanExclusionRequest,
  InstallmentPlanPatchRequest,
  InstallmentTransactionLinkRequest,
  InstallmentTransactionLinkBulkRequest,
  InstallmentTransactionMappingParams,
  InstallmentTransactionSuggestionParams,
  CategoryBreakdownParams,
  SubcategoryBreakdownParams,
  MerchantTreemapNode,
  AutoClassificationSettingsPatchRequest,
  MerchantAliasRuleRequest,
  LoanMerchantRuleRequest,
} from '../types/transaction'

export const txKeys = {
  list: (params: TransactionListParams) => ['transactions', 'list', params] as const,
  filterOptions: () => ['transactions', 'filterOptions'] as const,
  loanAccounts: (params: LoanAccountsParams = {}) => ['transactions', 'loanAccounts', params] as const,
  loanTransactionMappings: (params: LoanTransactionMappingParams) =>
    ['transactions', 'loanTransactionMappings', params] as const,
  installmentPlans: () => ['transactions', 'installmentPlans'] as const,
  installmentTransactionMappings: (params: InstallmentTransactionMappingParams) =>
    ['transactions', 'installmentTransactionMappings', params] as const,
  installmentTransactionSuggestions: (params: InstallmentTransactionSuggestionParams) =>
    ['transactions', 'installmentTransactionSuggestions', params] as const,
  autoClassificationSettings: () => ['transactions', 'autoClassificationSettings'] as const,
  merchantAliasRules: () => ['transactions', 'merchantAliasRules'] as const,
  loanMerchantRules: () => ['transactions', 'loanMerchantRules'] as const,
  categoryTimeline: (params: { start_month?: string; end_month?: string; start_date?: string; end_date?: string; include_income?: boolean }) => ['transactions', 'categoryTimeline', params] as const,
  categoryBreakdown: (params: CategoryBreakdownParams) => ['transactions', 'categoryBreakdown', params] as const,
  subcategoryBreakdown: (params: SubcategoryBreakdownParams | null) => ['transactions', 'subcategoryBreakdown', params] as const,
  dailySpend: (params: { month?: string; start_date?: string; end_date?: string; include_income?: boolean }) => ['transactions', 'dailySpend', params] as const,
  merchantTreemap: (params: { start_month?: string; end_month?: string; start_date?: string; end_date?: string; include_income?: boolean } | null) =>
    ['transactions', 'merchantTreemap', params] as const,
}

/** keepPrevious: 조건을 바꾸는 동안 앞 목록을 흐리게 남겨 화면이 튀지 않게 한다. */
export function useTransactionList(params: TransactionListParams = {}, { keepPrevious = false } = {}) {
  return useQuery({
    queryKey: txKeys.list(params),
    queryFn: () => transactionApi.list(params),
    placeholderData: keepPrevious ? keepPreviousData : undefined,
  })
}

export function useTransactionDetail(id: number | null) {
  return useQuery({
    queryKey: ['transactions', 'detail', id],
    queryFn: () => transactionApi.detail(id!),
    enabled: id !== null,
  })
}

/** 저장 전에 보는 값이라 묵은 결과를 다시 쓰지 않는다. */
export function useTransactionTypePreview(id: number, typeUser: TransactionTypeValue | null, enabled: boolean) {
  return useQuery({
    queryKey: ['transactions', 'typePreview', id, typeUser],
    queryFn: () => transactionApi.typePreview(id, typeUser),
    enabled,
    staleTime: 0,
  })
}

export function useTransactionFilterOptions() {
  return useQuery({
    queryKey: txKeys.filterOptions(),
    queryFn: transactionApi.filterOptions,
    staleTime: Infinity,
  })
}

export function useLoanAccounts(params: LoanAccountsParams = {}) {
  return useQuery({
    queryKey: txKeys.loanAccounts(params),
    queryFn: () => transactionApi.loanAccounts(params),
  })
}

export function useLoanTransactionMappings(params: LoanTransactionMappingParams = {}) {
  return useQuery({
    queryKey: txKeys.loanTransactionMappings(params),
    queryFn: () => transactionApi.loanTransactionMappings(params),
  })
}

export function useInstallmentPlans() {
  return useQuery({
    queryKey: txKeys.installmentPlans(),
    queryFn: transactionApi.installmentPlans,
  })
}

export function useInstallmentTransactionMappings(params: InstallmentTransactionMappingParams = {}) {
  return useQuery({
    queryKey: txKeys.installmentTransactionMappings(params),
    queryFn: () => transactionApi.installmentTransactionMappings(params),
  })
}

export function useInstallmentTransactionSuggestions(params: InstallmentTransactionSuggestionParams = {}, enabled = true) {
  return useQuery({
    queryKey: txKeys.installmentTransactionSuggestions(params),
    queryFn: () => transactionApi.installmentTransactionSuggestions(params),
    enabled,
  })
}

export function useAutoClassificationSettings() {
  return useQuery({
    queryKey: txKeys.autoClassificationSettings(),
    queryFn: transactionApi.autoClassificationSettings,
  })
}

export function useLoanMerchantRules() {
  return useQuery({
    queryKey: txKeys.loanMerchantRules(),
    queryFn: transactionApi.loanMerchantRules,
  })
}

export function useMerchantAliasRules() {
  return useQuery({
    queryKey: txKeys.merchantAliasRules(),
    queryFn: transactionApi.merchantAliasRules,
  })
}

export function useCategoryTimeline(params: { start_month?: string; end_month?: string; start_date?: string; end_date?: string; include_income?: boolean } = {}) {
  return useQuery({
    queryKey: txKeys.categoryTimeline(params),
    queryFn: () => transactionApi.categoryTimeline(params),
  })
}

export function useIncomeCategoryTimeline(params: { start_month?: string; end_month?: string; start_date?: string; end_date?: string; include_income?: boolean } = {}) {
  return useQuery({
    queryKey: ['transactions', 'incomeCategoryTimeline', params],
    queryFn: () => transactionApi.incomeCategoryTimeline(params),
  })
}

export function useIncomeCategoryBreakdown(params: { start_month?: string; end_month?: string; start_date?: string; end_date?: string; include_income?: boolean } = {}) {
  return useQuery({
    queryKey: ['transactions', 'incomeCategoryBreakdown', params],
    queryFn: () => transactionApi.incomeCategoryBreakdown(params),
  })
}

export function useCategoryBreakdown(params: CategoryBreakdownParams = {}) {
  return useQuery({
    queryKey: txKeys.categoryBreakdown(params),
    queryFn: () => transactionApi.categoryBreakdown(params),
  })
}

export function useSubcategoryBreakdown(params: SubcategoryBreakdownParams | null) {
  return useQuery({
    queryKey: txKeys.subcategoryBreakdown(params),
    queryFn: () => transactionApi.subcategoryBreakdown(params!),
    enabled: !!params,
  })
}

export function useDailySpend(params: { month: string; start_date?: string; end_date?: string; include_income?: boolean } | null) {
  return useQuery({
    queryKey: txKeys.dailySpend(params ?? {}),
    queryFn: () => transactionApi.dailySpend(params!),
    enabled: !!params,
    retry: false,
  })
}

export function useMerchantTreemap(
  params: { start_month?: string; end_month?: string; start_date?: string; end_date?: string; include_income?: boolean } | null,
) {
  return useQuery<{ items: MerchantTreemapNode[] }>({
    queryKey: txKeys.merchantTreemap(params),
    queryFn: () => transactionApi.merchantTreemap(params!),
    enabled: !!params,
  })
}

export function useUpdateTransaction() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: TransactionUpdateRequest }) =>
      transactionApi.update(id, data),
    onSuccess: () => { void invalidateLedger(qc, 'transactions') },
  })
}

export function useDeleteTransaction() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => transactionApi.delete(id),
    onSuccess: () => { void invalidateLedger(qc, 'transactions') },
  })
}

export function useRestoreTransaction() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => transactionApi.restore(id),
    onSuccess: () => { void invalidateLedger(qc, 'transactions') },
  })
}

export function useBulkUpdateTransactions() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: TransactionBulkUpdateRequest) => transactionApi.bulkUpdate(data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useBulkDeletePreview() {
  return useMutation({
    mutationFn: (data: TransactionBulkMutationRequest) =>
      transactionApi.bulkDeletePreview(data),
  })
}

export function useBulkDeleteTransactions() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: TransactionBulkMutationRequest) => transactionApi.bulkDelete(data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useBulkRestorePreview() {
  return useMutation({
    mutationFn: (data: TransactionBulkMutationRequest) =>
      transactionApi.bulkRestorePreview(data),
  })
}

export function useBulkRestoreTransactions() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: TransactionBulkMutationRequest) => transactionApi.bulkRestore(data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useBulkLinkTransactionsToLoan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: LoanTransactionLinkBulkRequest) => transactionApi.bulkLoanLink(data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useReviewLoanTransactionCandidate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      transactionId,
      data,
    }: {
      transactionId: number
      data: LoanCandidateReviewPatchRequest
    }) => transactionApi.reviewLoanTransactionCandidate(transactionId, data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useUpdateLoanAccountMetadata() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: LoanAccountMetadataUpdateRequest) =>
      transactionApi.updateLoanAccountMetadata(data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useCreateInstallmentPlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: InstallmentPlanCreateRequest) =>
      transactionApi.createInstallmentPlan(data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function usePatchInstallmentPlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: InstallmentPlanPatchRequest }) =>
      transactionApi.patchInstallmentPlan(id, data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useLinkTransactionToInstallment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: InstallmentTransactionLinkRequest }) =>
      transactionApi.linkTransactionToInstallment(id, data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useUnlinkTransactionFromInstallment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => transactionApi.unlinkTransactionFromInstallment(id),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useBulkLinkTransactionsToInstallment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: InstallmentTransactionLinkBulkRequest) =>
      transactionApi.bulkLinkTransactionsToInstallment(data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function usePatchAutoClassificationSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: AutoClassificationSettingsPatchRequest) =>
      transactionApi.patchAutoClassificationSettings(data),
    onSuccess: () => invalidateLedger(qc, 'autoClassification'),
  })
}

export function useUpsertMerchantAliasRule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: MerchantAliasRuleRequest) =>
      transactionApi.upsertMerchantAliasRule(data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useApplyMerchantAliasRules() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => transactionApi.applyMerchantAliasRules(),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useUpsertLoanMerchantRule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: LoanMerchantRuleRequest) =>
      transactionApi.upsertLoanMerchantRule(data),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useApplyLoanMerchantRules() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => transactionApi.applyLoanMerchantRules(),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useUnlinkInactiveTransactionFromInstallment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => transactionApi.unlinkTransactionFromInstallment(id, { require_inactive: true }),
    onSuccess: () => invalidateLedger(qc, 'transactions'),
  })
}


export function useAcceptLoanSuggestions() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (data: LoanSuggestionAcceptRequest) => transactionApi.acceptLoanSuggestions(data), onSuccess: () => invalidateLedger(qc, 'transactions') })
}

export function useInstallmentPlanCandidates(includeDismissed = false) {
  return useQuery({ queryKey: ['transactions', 'installmentPlanCandidates', includeDismissed], queryFn: () => transactionApi.installmentPlanCandidates(includeDismissed) })
}

export function useReviewInstallmentCompletion() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: InstallmentCompletionReviewRequest) => transactionApi.reviewInstallmentCompletion(data),
    // A conflicting review can also change the visible targets and counts.
    onSettled: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useReviewInstallmentPlanExclusion() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: InstallmentPlanExclusionRequest) => transactionApi.reviewInstallmentPlanExclusion(data),
    // A refused request means the suggestions changed, so refresh them as well.
    onSettled: () => invalidateLedger(qc, 'transactions'),
  })
}

export function useReviewInstallmentCandidate() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: ({ key, status }: { key: string; status: 'pending' | 'not_installment' }) => transactionApi.reviewInstallmentCandidate(key, status), onSuccess: () => invalidateLedger(qc, 'transactions') })
}

export function useCreatePlanFromCandidate() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: ({ key, data }: { key: string; data: InstallmentCandidateCreateRequest }) => transactionApi.createPlanFromCandidate(key, data), onSuccess: () => invalidateLedger(qc, 'transactions') })
}

export function useAcceptInstallmentSuggestions() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (data: InstallmentSuggestionAcceptRequest) => transactionApi.acceptInstallmentSuggestions(data), onSuccess: () => invalidateLedger(qc, 'transactions') })
}
