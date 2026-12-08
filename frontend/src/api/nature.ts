import { apiFetch } from '../lib/apiClient'
import type {
  AdjustabilityValue,
  BulkAdjustabilityRequest,
  BulkTransferPurposeRequest,
  BulkTransactionEditResponse,
  CategoryAdjustabilityDefault,
  CategoryAdjustabilityDefaultRequest,
  MembershipAction,
  RecurringCommitment,
  RecurringMergeSuggestion,
  RecurringCommitmentMergeRequest,
  RecurringCommitmentCreateRequest,
  RecurringCommitmentMembers,
  RecurringCommitmentUpdateRequest,
  RecurringRenamedCandidateList,
  RecurringRenamedCandidateReview,
  TransactionNature,
  TransactionMembershipRequest,
  TransferPurposeDetail,
  TransferPurposeRule,
  TransferPurposeRuleCreateRequest,
  TransferPurposeRuleUpdateRequest,
  TransferPurposeValue,
} from '../types/nature'

const JSON_HEADERS = { 'Content-Type': 'application/json' }
const RENAMED_CANDIDATES = '/nature/recurring-commitments/renamed-candidates'

/** 두 축(T056)과 이체 목적(T061) — 값은 사람이 고른 것만 쓴다. 모든 경로에 API 키가 필요하다. */
export const natureApi = {
  bulkSetAdjustability: (data: BulkAdjustabilityRequest) =>
    apiFetch<BulkTransactionEditResponse>('/nature/transactions/bulk-adjustability', {
      method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(data),
    }),

  bulkSetTransferPurpose: (data: BulkTransferPurposeRequest) =>
    apiFetch<BulkTransactionEditResponse>('/transfer-purposes/transactions/bulk', {
      method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(data),
    }),

  categoryDefaults: () => apiFetch<{ items: CategoryAdjustabilityDefault[] }>('/nature/category-defaults'),

  setCategoryDefault: (data: CategoryAdjustabilityDefaultRequest) =>
    apiFetch<CategoryAdjustabilityDefault>('/nature/category-defaults', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify(data),
    }),

  deleteCategoryDefault: (id: number) => apiFetch<void>(`/nature/category-defaults/${id}`, { method: 'DELETE' }),

  commitments: () => apiFetch<{ items: RecurringCommitment[]; pending_confirmation_count: number; merge_suggestions: RecurringMergeSuggestion[] }>('/nature/recurring-commitments'),

  createCommitment: (data: RecurringCommitmentCreateRequest) =>
    apiFetch<RecurringCommitment>('/nature/recurring-commitments', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(data),
    }),

  updateCommitment: (id: number, data: RecurringCommitmentUpdateRequest) =>
    apiFetch<RecurringCommitment>(`/nature/recurring-commitments/${id}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify(data),
    }),

  endCommitment: (id: number, endDate: string) =>
    apiFetch<RecurringCommitment>(`/nature/recurring-commitments/${id}/end`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ end_date: endDate }),
    }),

  deleteCommitment: (id: number) => apiFetch<void>(`/nature/recurring-commitments/${id}`, { method: 'DELETE' }),

  mergeCommitments: (data: RecurringCommitmentMergeRequest) =>
    apiFetch<RecurringCommitment>('/nature/recurring-commitments/merge', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(data) }),

  bulkDeleteCommitments: (ids: number[]) =>
    apiFetch<void>('/nature/recurring-commitments/bulk-delete', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ ids }) }),

  commitmentMembers: (id: number) =>
    apiFetch<RecurringCommitmentMembers>(`/nature/recurring-commitments/${id}/members`),

  renamedCandidates: (includeDismissed: boolean, commitmentId?: number) => {
    const params = new URLSearchParams({ include_dismissed: String(includeDismissed) })
    if (commitmentId !== undefined) params.set('commitment_id', String(commitmentId))
    return apiFetch<RecurringRenamedCandidateList>(`${RENAMED_CANDIDATES}?${params}`)
  },

  reviewRenamedCandidate: (key: string, data: RecurringRenamedCandidateReview) =>
    apiFetch<RecurringRenamedCandidateReview & { candidate_key: string }>(`${RENAMED_CANDIDATES}/${encodeURIComponent(key)}/review`, {
      method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(data),
    }),

  editCommitmentMembers: (id: number, action: MembershipAction, transactionIds: number[]) =>
    apiFetch<void>(`/nature/recurring-commitments/${id}/members${action === 'add' ? '' : `/${action}`}`, {
      method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ transaction_ids: transactionIds }),
    }),

  transaction: (id: number) => apiFetch<TransactionNature>(`/nature/transactions/${id}`),

  setTransactionMembership: (id: number, data: TransactionMembershipRequest) =>
    apiFetch<TransactionNature>(`/nature/transactions/${id}/commitment`, {
      method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(data),
    }),

  setTransactionAdjustability: (id: number, adjustability: AdjustabilityValue) =>
    apiFetch<TransactionNature>(`/nature/transactions/${id}/adjustability`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ adjustability }),
    }),

  clearTransactionAdjustability: (id: number) =>
    apiFetch<TransactionNature>(`/nature/transactions/${id}/adjustability`, { method: 'DELETE' }),

  transferPurpose: (id: number) => apiFetch<TransferPurposeDetail>(`/transfer-purposes/transactions/${id}`),

  setTransferPurpose: (id: number, purpose: TransferPurposeValue) =>
    apiFetch<TransferPurposeDetail>(`/transfer-purposes/transactions/${id}`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ purpose }),
    }),

  clearTransferPurpose: (id: number) =>
    apiFetch<TransferPurposeDetail>(`/transfer-purposes/transactions/${id}`, { method: 'DELETE' }),

  transferRules: () => apiFetch<{ items: TransferPurposeRule[] }>('/transfer-purposes/rules'),

  createTransferRule: (data: TransferPurposeRuleCreateRequest) =>
    apiFetch<TransferPurposeRule>('/transfer-purposes/rules', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(data),
    }),

  updateTransferRule: (id: number, data: TransferPurposeRuleUpdateRequest) =>
    apiFetch<TransferPurposeRule>(`/transfer-purposes/rules/${id}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify(data),
    }),

  deleteTransferRule: (id: number) => apiFetch<void>(`/transfer-purposes/rules/${id}`, { method: 'DELETE' }),
}
