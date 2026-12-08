import type { OneOffMode, SpendCubeRow, SpendScope } from '../../types/metrics'
import type { ReadContributionsResponse } from '../../types/readSurface'

export type AnalysisBasis = { period: string; one_off: OneOffMode; spend_scope: SpendScope }

export function categoryLabel(category: string) {
  return category === '' ? '미분류(빈 값)' : category
}

export function signedWon(amount: number) {
  return `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${Math.abs(amount).toLocaleString('ko-KR')}원`
}

export function won(amount: number | null | undefined) {
  return amount == null ? '자료 없음' : `${amount.toLocaleString('ko-KR')}원`
}

export function percent(rate: number | null | undefined) {
  return rate == null ? '—' : `${new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 }).format(rate)}`
}

export type ContributionData = ReadContributionsResponse['data']
export type WaterfallStep = { id: string; label: string; start: number; end: number; amount: number; kind: 'total' | 'delta' }

/** Use the untruncated change total, not a sum of the returned subset. */
export function waterfallSteps(data: ContributionData): WaterfallStep[] {
  const { baseline_total: previous, target_total: target, change_total: change } = data
  if (data.comparison.baseline_method !== 'previous_month' || data.comparison.baseline_status === 'none'
    || previous == null || target == null || change == null || previous + change !== target) return []
  const changes = data.items.flatMap((item) => item.change_amount == null || item.change_amount === 0 ? [] : [
    { id: `category:${item.category}`, label: categoryLabel(item.category), amount: item.change_amount },
  ])
  const visible = [
    ...changes.filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 4),
    ...changes.filter((item) => item.amount < 0).sort((a, b) => a.amount - b.amount).slice(0, 4),
  ]
  const hiddenChanged = changes.length - visible.length
  const truncatedCount = Math.max(0, (data.items_summary?.total_count ?? data.items.length) - data.items.length)
  const omitted = hiddenChanged + truncatedCount
  const remainder = change - visible.reduce((sum, item) => sum + item.amount, 0)
  if (omitted > 0 || remainder !== 0) visible.push({
    id: '__synthetic_other__', label: `그 밖의 ${Math.max(0, omitted)}개`, amount: remainder,
  })

  let running = previous
  const steps: WaterfallStep[] = [{ id: '__previous__', label: '전달', start: 0, end: previous, amount: previous, kind: 'total' }]
  for (const item of visible) {
    const start = running
    running += item.amount
    steps.push({ ...item, start, end: running, kind: 'delta' })
  }
  steps.push({ id: '__target__', label: '선택월', start: 0, end: target, amount: target, kind: 'total' })
  return steps
}

export function rankCategories(rows: SpendCubeRow[]) {
  return rows.map((row) => ({ category: row.effective_category_major ?? '', amount: row.amount }))
    .sort((a, b) => Number(a.category === '기타') - Number(b.category === '기타')
      || b.amount - a.amount || a.category.localeCompare(b.category, 'ko'))
}

export function cubeParams({ period, one_off, spend_scope }: AnalysisBasis) {
  return { start_period: period, end_period: period, one_off, spend_scope }
}

export const SERIES_PALETTE = Array.from({ length: 11 }, (_, index) => `var(--ds-chart-${index + 1})`)
