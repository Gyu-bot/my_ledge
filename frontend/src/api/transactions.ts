import { buildLedgerQuery as buildQuery } from '../lib/utils'
import { apiFetch } from '../lib/apiClient'
import { monthSpanToDateRange, monthToDateRange } from '../lib/dateRange'
import type {
  TransactionListResponse,
  TransactionResponse,
  LoanSuggestionAcceptRequest,
  InstallmentPlanCandidate,
  InstallmentCandidateCreateRequest,
  InstallmentCompletionReviewRequest,
  InstallmentSuggestionAcceptRequest,
  TransactionListParams,
  TransactionFilterOptionsResponse,
  TransactionTypePreview,
  TransactionTypeValue,
  TransactionUpdateRequest,
  TransactionBulkUpdateRequest,
  TransactionBulkMutationRequest,
  TransactionBulkMutationPreview,
  TransactionBulkMutationResponse,
  LoanAccountCandidate,
  LoanAccountMetadataUpdateRequest,
  LoanAccountsParams,
  LoanAccountsResponse,
  LoanCandidateReviewPatchRequest,
  LoanCandidateReviewResponse,
  LoanTransactionLinkBulkRequest,
  LoanTransactionLinkBulkResponse,
  LoanTransactionMappingListResponse,
  LoanTransactionMappingParams,
  InstallmentPlansResponse,
  InstallmentPlanExclusionRequest,
  InstallmentPlanCreateRequest,
  InstallmentPlanPatchRequest,
  InstallmentTransactionLinkItem,
  InstallmentTransactionLinkRequest,
  InstallmentTransactionLinkBulkRequest,
  InstallmentTransactionLinkBulkResponse,
  InstallmentTransactionMappingListResponse,
  InstallmentTransactionMappingParams,
  InstallmentTransactionSuggestionListResponse,
  InstallmentTransactionSuggestionParams,
  InstallmentPlanResponse,
  CategoryTimelineItem,
  CategoryBreakdownItem,
  CategoryBreakdownParams,
  SubcategoryBreakdownParams,
  MerchantTreemapNode,
  AutoClassificationSettings,
  AutoClassificationSettingsPatchRequest,
  MerchantAliasRuleRequest,
  MerchantAliasRuleListResponse,
  MerchantAliasRuleResponse,
  LoanMerchantRuleRequest,
  LoanMerchantRuleListResponse,
  LoanMerchantRuleResponse,
  AutoClassificationApplyResponse,
} from '../types/transaction'

async function loadTransactionsForDateRange(params: {
  start_date?: string
  end_date?: string
  include_income?: boolean
}) {
  const type = params.include_income ? 'income_expense' : '지출'
  const perPage = 200
  const firstPage = await apiFetch<TransactionListResponse>(`/transactions${buildQuery({
    start_date: params.start_date,
    end_date: params.end_date,
    type,
    page: 1,
    per_page: perPage,
  })}`)

  const items = [...firstPage.items]
  const totalPages = Math.max(1, Math.ceil(firstPage.total / firstPage.per_page))

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await apiFetch<TransactionListResponse>(`/transactions${buildQuery({
      start_date: params.start_date,
      end_date: params.end_date,
      type,
      page,
      per_page: perPage,
    })}`)
    items.push(...nextPage.items)
  }

  return items
}

const listInstallmentMappings = (params: InstallmentTransactionMappingParams = {}) =>
  apiFetch<InstallmentTransactionMappingListResponse>(`/installment-transaction-links${buildQuery(params)}`)

export const transactionApi = {
  list: (params: TransactionListParams = {}) => {
    const { start_month, end_month, start_date, end_date, ...rest } = params
    return apiFetch<TransactionListResponse>(`/transactions${buildQuery({
      ...monthSpanToDateRange(start_month, end_month),
      ...(start_date ? { start_date } : {}),
      ...(end_date ? { end_date } : {}),
      ...rest,
    })}`)
  },

  detail: (id: number) => apiFetch<TransactionResponse>(`/transactions/${id}`),
  /** type_user가 null이면 원본 유형으로 되돌릴 때를 미리 본다. */
  typePreview: (id: number, typeUser: TransactionTypeValue | null) =>
    apiFetch<TransactionTypePreview>(`/transactions/${id}/type-preview${buildQuery({ type_user: typeUser ?? undefined })}`),

  filterOptions: () =>
    apiFetch<TransactionFilterOptionsResponse>('/transactions/filter-options'),

  update: (id: number, data: TransactionUpdateRequest) =>
    apiFetch<void>(`/transactions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  delete: (id: number) =>
    apiFetch<void>(`/transactions/${id}`, { method: 'DELETE' }),

  restore: (id: number) =>
    apiFetch<void>(`/transactions/${id}/restore`, { method: 'POST' }),

  bulkUpdate: (data: TransactionBulkUpdateRequest) =>
    apiFetch<{ updated: number }>('/transactions/bulk-update', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  bulkDeletePreview: (data: TransactionBulkMutationRequest) =>
    apiFetch<TransactionBulkMutationPreview>('/transactions/bulk-delete/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  bulkDelete: (data: TransactionBulkMutationRequest) =>
    apiFetch<TransactionBulkMutationResponse>('/transactions/bulk-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  bulkRestorePreview: (data: TransactionBulkMutationRequest) =>
    apiFetch<TransactionBulkMutationPreview>('/transactions/bulk-restore/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  bulkRestore: (data: TransactionBulkMutationRequest) =>
    apiFetch<TransactionBulkMutationResponse>('/transactions/bulk-restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  loanAccounts: (params: LoanAccountsParams = {}) => {
    const query = new URLSearchParams()
    if (params.include_hidden) query.set('include_hidden', 'true')
    const suffix = query.toString()
    return apiFetch<LoanAccountsResponse>(`/loan-accounts${suffix ? `?${suffix}` : ''}`)
  },

  updateLoanAccountMetadata: (data: LoanAccountMetadataUpdateRequest) =>
    apiFetch<LoanAccountCandidate>('/loan-accounts', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  bulkLoanLink: (data: LoanTransactionLinkBulkRequest) =>
    apiFetch<LoanTransactionLinkBulkResponse>('/transactions/loan-links/bulk', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  acceptLoanSuggestions: (data: LoanSuggestionAcceptRequest) =>
    apiFetch<{ updated: number }>('/transactions/loan-links/accept-suggestions', { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } }),

  installmentPlanCandidates: (includeDismissed = false) =>
    apiFetch<{ items: InstallmentPlanCandidate[] }>(`/installment-plan-candidates?include_dismissed=${includeDismissed}`),

  reviewInstallmentCompletion: (data: InstallmentCompletionReviewRequest) =>
    apiFetch<{ updated: number }>('/installment-completion-reviews', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  reviewInstallmentPlanExclusion: (data: InstallmentPlanExclusionRequest) =>
    apiFetch<{ updated: number }>('/installment-plan-exclusions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  reviewInstallmentCandidate: (key: string, status: 'pending' | 'not_installment') =>
    apiFetch<{ series_key: string; review_status: 'pending' | 'not_installment' }>(`/installment-plan-candidates/${key}/review`, { method: 'PATCH', body: JSON.stringify({ review_status: status }), headers: { 'Content-Type': 'application/json' } }),

  createPlanFromCandidate: (key: string, data: InstallmentCandidateCreateRequest) =>
    apiFetch<InstallmentPlanResponse>(`/installment-plan-candidates/${key}/create-plan`, { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } }),

  acceptInstallmentSuggestions: (data: InstallmentSuggestionAcceptRequest) =>
    apiFetch<{ updated: number }>('/transactions/installment-links/accept-suggestions', { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } }),

  loanTransactionMappings: (params: LoanTransactionMappingParams = {}) =>
    apiFetch<LoanTransactionMappingListResponse>(`/loan-transaction-links${buildQuery(params)}`),

  reviewLoanTransactionCandidate: (transactionId: number, data: LoanCandidateReviewPatchRequest) =>
    apiFetch<LoanCandidateReviewResponse>(`/loan-transaction-links/${transactionId}/review`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  installmentPlans: () =>
    apiFetch<InstallmentPlansResponse>('/installment-plans'),

  createInstallmentPlan: (data: InstallmentPlanCreateRequest) =>
    apiFetch<InstallmentPlanResponse>('/installment-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  patchInstallmentPlan: (id: number, data: InstallmentPlanPatchRequest) =>
    apiFetch<InstallmentPlanResponse>(`/installment-plans/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  installmentTransactionMappings: listInstallmentMappings,
  listInstallmentMappings,

  installmentTransactionSuggestions: (params: InstallmentTransactionSuggestionParams = {}) =>
    apiFetch<InstallmentTransactionSuggestionListResponse>(`/installment-transaction-suggestions${buildQuery(params)}`),

  linkTransactionToInstallment: (id: number, data: InstallmentTransactionLinkRequest) =>
    apiFetch<InstallmentTransactionLinkItem>(`/transactions/${id}/installment-link`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  unlinkTransactionFromInstallment: (id: number, options?: { require_inactive?: boolean }) =>
    apiFetch<void>(`/transactions/${id}/installment-link${buildQuery(options ?? {})}`, {
      method: 'DELETE',
    }),

  bulkLinkTransactionsToInstallment: (data: InstallmentTransactionLinkBulkRequest) =>
    apiFetch<InstallmentTransactionLinkBulkResponse>('/transactions/installment-links/bulk', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  autoClassificationSettings: () =>
    apiFetch<AutoClassificationSettings>('/auto-classification/settings'),

  patchAutoClassificationSettings: (data: AutoClassificationSettingsPatchRequest) =>
    apiFetch<AutoClassificationSettings>('/auto-classification/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  merchantAliasRules: () =>
    apiFetch<MerchantAliasRuleListResponse>('/auto-classification/merchant-alias-rules'),

  upsertMerchantAliasRule: (data: MerchantAliasRuleRequest) =>
    apiFetch<MerchantAliasRuleResponse>('/auto-classification/merchant-alias-rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  applyMerchantAliasRules: () =>
    apiFetch<AutoClassificationApplyResponse>('/auto-classification/apply/merchant-alias-rules', {
      method: 'POST',
    }),

  loanMerchantRules: () =>
    apiFetch<LoanMerchantRuleListResponse>('/auto-classification/loan-merchant-rules'),

  upsertLoanMerchantRule: (data: LoanMerchantRuleRequest) =>
    apiFetch<LoanMerchantRuleResponse>('/auto-classification/loan-merchant-rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  applyLoanMerchantRules: () =>
    apiFetch<AutoClassificationApplyResponse>('/auto-classification/apply/loan-merchant-rules', {
      method: 'POST',
    }),

  incomeCategoryTimeline: (params: CategoryBreakdownParams = {}) =>
    apiFetch<{ items: CategoryTimelineItem[] }>(`/transactions/by-category/timeline${buildQuery({
      ...monthSpanToDateRange(params.start_month, params.end_month),
      ...(params.start_date ? { start_date: params.start_date } : {}),
      ...(params.end_date ? { end_date: params.end_date } : {}),
      type: '수입',
    })}`),

  incomeCategoryBreakdown: (params: CategoryBreakdownParams = {}) =>
    apiFetch<{ items: CategoryBreakdownItem[] }>(`/transactions/by-category${buildQuery({
      ...monthSpanToDateRange(params.start_month, params.end_month),
      ...(params.start_date ? { start_date: params.start_date } : {}),
      ...(params.end_date ? { end_date: params.end_date } : {}),
      type: '수입',
      level: 'major',
    })}`),

  categoryTimeline: async (params: CategoryBreakdownParams = {}) => {
    const range = {
      ...monthSpanToDateRange(params.start_month, params.end_month),
      ...(params.start_date ? { start_date: params.start_date } : {}),
      ...(params.end_date ? { end_date: params.end_date } : {}),
    }
    const [expense, income] = await Promise.all([
      apiFetch<{ items: CategoryTimelineItem[] }>(`/transactions/by-category/timeline${buildQuery({ ...range, type: '지출' })}`),
      params.include_income ? apiFetch<{ items: CategoryTimelineItem[] }>(`/transactions/by-category/timeline${buildQuery({ ...range, type: '수입' })}`) : Promise.resolve({ items: [] }),
    ])
    const totals = new Map<string, CategoryTimelineItem>()
    for (const item of [...expense.items.map((item) => ({ ...item, amount: -item.amount })), ...income.items]) {
      const key = JSON.stringify([item.period, item.category])
      totals.set(key, { ...item, amount: (totals.get(key)?.amount ?? 0) + item.amount })
    }
    return { items: [...totals.values()] }
  },

  categoryBreakdown: async (params: CategoryBreakdownParams = {}) => {
    const range = {
      ...monthSpanToDateRange(params.start_month, params.end_month),
      ...(params.start_date ? { start_date: params.start_date } : {}),
      ...(params.end_date ? { end_date: params.end_date } : {}),
      level: params.level,
    }
    const [expense, income] = await Promise.all([
      apiFetch<{ items: CategoryBreakdownItem[] }>(`/transactions/by-category${buildQuery({ ...range, type: '지출' })}`),
      params.include_income ? apiFetch<{ items: CategoryBreakdownItem[] }>(`/transactions/by-category${buildQuery({ ...range, type: '수입' })}`) : Promise.resolve({ items: [] }),
    ])
    const totals = new Map<string, number>()
    for (const item of [...expense.items.map((item) => ({ ...item, amount: -item.amount })), ...income.items]) {
      totals.set(item.category, (totals.get(item.category) ?? 0) + item.amount)
    }
    return { items: [...totals].map(([category, amount]) => ({ category, amount })) }
  },

  subcategoryBreakdown: async (params: SubcategoryBreakdownParams) => {
    const items = await loadTransactionsForDateRange({
      ...monthSpanToDateRange(params.start_month, params.end_month),
      ...(params.start_date ? { start_date: params.start_date } : {}),
      ...(params.end_date ? { end_date: params.end_date } : {}),
      include_income: params.include_income,
    })
    const grouped = new Map<string, number>()

    for (const item of items) {
      if (item.effective_category_major !== params.category_major) continue
      const category = item.effective_category_minor ?? '미분류'
      grouped.set(category, (grouped.get(category) ?? 0) + (item.type === '지출' ? -item.amount : item.amount))
    }

    return {
      items: Array.from(grouped.entries())
        .sort(([leftCategory, leftAmount], [rightCategory, rightAmount]) =>
          leftAmount - rightAmount || leftCategory.localeCompare(rightCategory),
        )
        .map(([category, amount]) => ({ category, amount })),
    }
  },

  dailySpend: async (params: { month: string; start_date?: string; end_date?: string; include_income?: boolean }) => {
    const items = await loadTransactionsForDateRange({
      ...monthToDateRange(params.month),
      ...(params.start_date ? { start_date: params.start_date } : {}),
      ...(params.end_date ? { end_date: params.end_date } : {}),
      include_income: params.include_income,
    })

    const totals = new Map<string, number>()
    for (const item of items) {
      totals.set(item.date, (totals.get(item.date) ?? 0) + item.amount)
    }

    return {
      items: Array.from(totals.entries())
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([date, amount]) => ({ date, amount })),
    }
  },

  merchantTreemap: async (params: {
    start_month?: string
    end_month?: string
    start_date?: string
    end_date?: string
    include_income?: boolean
  }) => {
    const items = await loadTransactionsForDateRange({
      ...monthSpanToDateRange(params.start_month, params.end_month),
      ...(params.start_date ? { start_date: params.start_date } : {}),
      ...(params.end_date ? { end_date: params.end_date } : {}),
      include_income: params.include_income,
    })

    const grouped = new Map<string, Map<string, number>>()
    for (const item of items) {
      const category = item.effective_category_major || '기타'
      const merchant = item.merchant || item.description || '기타'
      const merchants = grouped.get(category) ?? new Map<string, number>()
      merchants.set(merchant, (merchants.get(merchant) ?? 0) + (item.type === '지출' ? -item.amount : item.amount))
      grouped.set(category, merchants)
    }

    const tree: MerchantTreemapNode[] = Array.from(grouped.entries())
      .map(([category, merchants]) => {
        const children = Array.from(merchants.entries())
          .map(([merchant, amount]) => ({
            name: merchant,
            value: amount,
          }))
          .filter((node) => node.value !== 0)
          .sort((left, right) => Math.abs(right.value) - Math.abs(left.value))

        return {
          name: category,
          value: children.reduce((sum, node) => sum + node.value, 0),
          children,
        }
      })
      .filter((node) => node.children.length > 0)
      .sort((left, right) => Math.abs(right.value) - Math.abs(left.value))

    return { items: tree }
  },
}
