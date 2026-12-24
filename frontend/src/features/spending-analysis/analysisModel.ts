import { formatNetWon } from '../../ds/format'
import type { BaselineMethod, ComparisonBasis, OneOffMode, SpendCubeRow, SpendScope } from '../../types/metrics'
import type { ReadContributionsResponse } from '../../types/readSurface'

export type AnalysisBasis = { period: string; one_off: OneOffMode; spend_scope: SpendScope }

export function categoryLabel(category: string) {
  return category === '' ? '미분류(빈 값)' : category
}

export { formatSignedWon as signedWon } from '../../ds/format'

export function won(amount: number | null | undefined) {
  return amount == null ? '자료 없음' : formatNetWon(amount)
}

export function percent(rate: number | null | undefined) {
  return rate == null ? '—' : `${new Intl.NumberFormat('ko-KR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rate)}`
}

export type ContributionData = ReadContributionsResponse['data']
export type WaterfallStep = { id: string; label: string; start: number; end: number; amount: number; kind: 'total' | 'delta' }

/** 비교 기준의 요청 값. 직전 달은 진행월이어도 한 달 전체와 비교하고, 중앙값은 같은 경과일끼리 비교한다. */
export function comparisonParams(baseline: BaselineMethod) {
  return baseline === 'previous_month' ? { baseline, partial_month: 'full_previous_month' as const } : { baseline }
}

/**
 * 직전 달 합계에서 시작해 카테고리별 차이를 이어 붙이고 이번 달 합계로 끝낸다.
 * 차이가 큰 다섯 개만 이름을 적고 나머지는 "그 밖"으로 더한다.
 * 시작 + 차이의 합이 끝과 1원이라도 다르면 그리지 않는다.
 */
export function waterfallSteps(data: ContributionData): WaterfallStep[] {
  const { baseline_total: base, target_total: target, comparison } = data
  if (comparison.baseline_status === 'none' || base == null || target == null) return []
  const changes = data.items.flatMap((item) => item.change_amount == null || item.change_amount === 0 ? [] : [
    { id: `category:${item.category}`, label: categoryLabel(item.category), amount: item.change_amount },
  ]).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
  const summary = data.items_summary
  const visible = changes.slice(0, 5)
  const rest = changes.slice(5)
  const omitted = rest.length + Math.max(0, (summary?.total_count ?? data.items.length) - data.items.length)
  const remainder = rest.reduce((total, item) => total + item.amount, summary?.not_returned_change_amount_sum ?? 0)
  if (remainder !== 0) visible.push({ id: '__synthetic_other__', label: `그 밖의 ${omitted}개`, amount: remainder })

  let running = base
  const deltas: WaterfallStep[] = visible.map((item) => {
    const start = running
    running += item.amount
    return { ...item, start, end: running, kind: 'delta' }
  })
  if (running !== target) return []
  const names = comparedMonths(comparison)
  return [
    { id: '__start__', label: names.from, start: 0, end: base, amount: base, kind: 'total' },
    ...deltas,
    { id: '__end__', label: names.to, start: 0, end: target, amount: target, kind: 'total' },
  ]
}

/** 진행월이면 며칠까지의 기록인지. 마감월이면 null. */
export function countedThrough(comparison: ComparisonBasis): number | null {
  return comparison.partial_month_handling === 'closed_month_full' || !comparison.target_end_date ? null : Number(comparison.target_end_date.slice(8))
}

/** 비교하는 두 달의 이름. "11월 한 달" → "12월 18일까지" */
export function comparedMonths(comparison: ComparisonBasis): { from: string; to: string } {
  const month = (period: string | null | undefined) => period ? `${Number(period.slice(5))}월` : null
  const day = countedThrough(comparison)
  const to = month(comparison.target_period) ?? '이번 달'
  return { from: `${month(comparison.baseline_periods[0]) ?? '직전 달'} 한 달`, to: day == null ? `${to} 한 달` : `${to} ${day}일까지` }
}

/** 비교 기준의 짧은 이름. 진행월이면 기준을 며칠까지 세었는지 함께 적는다. */
export function baselineName(method: BaselineMethod, handling: ComparisonBasis['partial_month_handling'] = 'closed_month_full') {
  if (method === 'previous_month') return handling === 'baseline_full_month' ? '직전 달 전체' : handling === 'same_elapsed_days' ? '지난달 같은 기간' : '직전 달'
  return handling === 'same_elapsed_days' ? '6개월 같은 기간 중앙값' : '6개월 중앙값'
}

export function rankCategories(rows: SpendCubeRow[]) {
  return rows.map((row) => ({ category: row.effective_category_major ?? '', amount: row.amount }))
    .sort((a, b) => Number(a.category === '기타') - Number(b.category === '기타')
      || b.amount - a.amount || a.category.localeCompare(b.category, 'ko'))
}

export function cubeParams({ period, one_off, spend_scope }: AnalysisBasis) {
  return { start_period: period, end_period: period, one_off, spend_scope }
}

export interface CategorySeries {
  category: string
  amounts: (number | null)[]
}

/** 6개월 합이 큰 다섯 개에만 고유 색을 주고 나머지는 회색으로 묶는다. */
export function categoryColors(rows: CategorySeries[]): Map<string, string> {
  const size = (row: CategorySeries) => row.amounts.reduce<number>((sum, value) => sum + Math.abs(value ?? 0), 0)
  return new Map(rows.filter((row) => row.category !== '기타' && size(row) > 0).sort((a, b) => size(b) - size(a)).slice(0, 5)
    .map((row, index) => [row.category, `var(--ds-chart-${index + 1})`]))
}
