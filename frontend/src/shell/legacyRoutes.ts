/** 예전 주소 → 지금 주소. 라우터와 테스트가 같은 표를 쓴다. */

/** 예전 `/data/*` (T067~T085). 조건(쿼리)과 위치(hash)는 그대로 넘긴다. */
export const LEGACY_DATA_ROUTES: Readonly<Record<string, string>> = {
  transactions: '/ledger',
  inbox: '/cleanup/inbox',
  nature: '/cleanup/defaults',
  transfers: '/cleanup/transfers',
  'one-off': '/cleanup/one-off',
  loans: '/cleanup/loans',
  installments: '/cleanup/installments',
  assets: '/cleanup/assets',
  status: '/records/status',
  import: '/records/import',
  reference: '/records/reference',
  settings: '/settings/limits',
  rules: '/settings/rules',
}

/** 더 예전 주소. 중간 주소를 거치지 않고 바로 지금 화면으로 간다. */
export const LEGACY_REDIRECTS: ReadonlyArray<{ from: string; to: string }> = [
  { from: '/analysis/spending', to: '/analysis' },
  { from: '/analysis/assets', to: '/net-worth' },
  { from: '/analysis/insights', to: '/analysis' },
  { from: '/signals', to: '/analysis' },
  { from: '/operations/workbench', to: '/ledger' },
  { from: '/operations/loan-mapping', to: '/cleanup/loans' },
  { from: '/operations/installments', to: '/cleanup/installments' },
  { from: '/operations/asset-settings', to: '/cleanup/assets' },
  { from: '/operations/auto-classification', to: '/settings/rules' },
  { from: '/operations/canonical-views', to: '/records/reference' },
  { from: '/operations/recurring-classification', to: '/cleanup/recurring' },
  { from: '/assets', to: '/net-worth' },
  { from: '/income', to: '/' },
  { from: '/transfers', to: '/' },
]

export function legacyDataTarget(slug: string, search: string, hash: string): string {
  const to = LEGACY_DATA_ROUTES[slug]
  if (!to) return '/'
  // 예전 거래 그룹 보기는 정기 지급 묶음이 대신한다.
  if (slug === 'transactions' && new URLSearchParams(search).get('view') === 'groups') return '/cleanup/recurring'
  if (slug === 'nature') {
    const params = new URLSearchParams(search)
    const recurring = params.get('tab') === 'recurring'
    params.delete('tab')
    const query = params.toString()
    return `${recurring ? '/cleanup/recurring' : to}${query ? `?${query}` : ''}${hash}`
  }
  return `${to}${search}${hash}`
}
