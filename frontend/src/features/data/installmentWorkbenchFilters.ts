import type { InstallmentLinkStateFilter } from '../../types/transaction'

export interface InstallmentWorkbenchFilters {
  search: string
  linked: InstallmentLinkStateFilter
  plan: string
  unconfirmedOnly: boolean
}

export const EMPTY_INSTALLMENT_FILTERS: InstallmentWorkbenchFilters = {
  search: '', linked: 'all', plan: '', unconfirmedOnly: false,
}

export function readInstallmentWorkbenchFilters(params: URLSearchParams): InstallmentWorkbenchFilters {
  const linked = params.get('linked')
  const plan = params.get('plan') ?? ''
  const unconfirmedOnly = params.get('unconfirmed_only') === '1'
  return {
    search: params.get('search') ?? '',
    linked: unconfirmedOnly ? 'unlinked' : linked === 'linked' || linked === 'unlinked' ? linked : 'all',
    plan: !unconfirmedOnly && /^[1-9]\d*$/.test(plan) ? plan : '',
    unconfirmedOnly,
  }
}

export function installmentMappingFilterParams(filters: InstallmentWorkbenchFilters) {
  return {
    search: filters.search || undefined,
    linked: filters.linked,
    installment_plan_id: filters.plan ? Number(filters.plan) : undefined,
    unconfirmed_only: filters.unconfirmedOnly || undefined,
  }
}

export function writeInstallmentWorkbenchFilters(current: URLSearchParams, filters: InstallmentWorkbenchFilters): URLSearchParams {
  const next = new URLSearchParams(current)
  next.set('tab', 'links')
  for (const key of ['search', 'linked', 'plan', 'unconfirmed_only']) next.delete(key)
  if (filters.search.trim()) next.set('search', filters.search.trim())
  if (filters.unconfirmedOnly) {
    next.set('linked', 'unlinked')
    next.set('unconfirmed_only', '1')
  } else {
    if (filters.linked !== 'all') next.set('linked', filters.linked)
    if (filters.plan) next.set('plan', filters.plan)
  }
  return next
}

export type InstallmentTab = 'plans' | 'links' | 'completed'

/** 거래를 거르는 조건만 담긴 주소는 거래 목록으로 연다. 예전 관측 탭은 계획 표로 합쳤다. */
export function readInstallmentTab(params: URLSearchParams): InstallmentTab {
  const tab = params.get('tab')
  if (tab === 'links' || tab === 'completed') return tab
  if (tab) return 'plans'
  return ['search', 'linked', 'plan', 'unconfirmed_only'].some((key) => params.has(key)) ? 'links' : 'plans'
}
