import { formatNetWon } from '../../ds/format'
import type { BaselineMethod, OneOffMode, SpendCubeRow, SpendScope } from '../../types/metrics'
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

/**
 * 0에서 시작해 카테고리별 차이를 이어 붙이고 "더한 값"으로 끝낸다.
 * 돌려받은 일부가 아니라 서버가 전체로 낸 합계(sum_item_changes)를 쓴다.
 * 중앙값 기준은 카테고리마다 따로 구하므로 전체 차이와 non_additive_gap만큼 다를 수 있다.
 */
export function waterfallSteps(data: ContributionData): WaterfallStep[] {
  const { baseline_total: base, target_total: target, change_total: change, sum_item_changes: sum } = data
  if (data.comparison.baseline_status === 'none' || base == null || target == null || change == null || sum == null
    || base + change !== target || sum + (data.non_additive_gap ?? 0) !== change) return []
  const changes = data.items.flatMap((item) => item.change_amount == null || item.change_amount === 0 ? [] : [
    { id: `category:${item.category}`, label: categoryLabel(item.category), amount: item.change_amount },
  ]).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
  const visible = changes.slice(0, 5)
  const truncatedCount = Math.max(0, (data.items_summary?.total_count ?? data.items.length) - data.items.length)
  const omitted = changes.length - visible.length + truncatedCount
  const remainder = sum - visible.reduce((total, item) => total + item.amount, 0)
  if (remainder !== 0) visible.push({ id: '__synthetic_other__', label: `그 밖의 ${omitted}개`, amount: remainder })

  let running = 0
  const steps: WaterfallStep[] = visible.map((item) => {
    const start = running
    running += item.amount
    return { ...item, start, end: running, kind: 'delta' }
  })
  steps.push({ id: '__total__', label: '더한 값', start: 0, end: sum, amount: sum, kind: 'total' })
  return steps
}

/** 비교 기준의 짧은 이름. 진행월은 같은 날짜까지만 비교한다. */
export function baselineName(method: BaselineMethod, sameElapsedDays = false) {
  if (method === 'previous_month') return sameElapsedDays ? '지난달 같은 기간' : '직전 달'
  return sameElapsedDays ? '6개월 같은 기간 중앙값' : '6개월 중앙값'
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
