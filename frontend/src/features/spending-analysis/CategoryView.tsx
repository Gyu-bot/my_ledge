import { useRef } from 'react'
import { TitledCard } from '../../components/ui/card'
import { useReadContributions, useReadSpendCube } from '../../hooks/useMetrics'
import type { BaselineMethod } from '../../types/metrics'
import { lastMonths, periodDateRange } from '../analysis/periods'
import { QueryMessage } from './AnalysisPrimitives'
import { CategoryShare, CategoryTrend } from './CategoryCharts'
import { CategoryDetail } from './CategoryDetail'
import { CategoryTable, type CategoryRow } from './CategoryTable'
import { WaterfallCard } from './WaterfallCard'
import { cubeParams, rankCategories, type AnalysisBasis } from './analysisModel'

export function CategoryView({ basis, baseline, selected, observed, asOf, onSelect }: {
  basis: AnalysisBasis
  baseline: BaselineMethod
  selected: string | null
  observed: Set<string>
  asOf: string | null
  onSelect: (category: string | null) => void
}) {
  const { period, ...scope } = basis
  const periods = lastMonths(period, 6)
  const cube = useReadSpendCube({ ...cubeParams(basis), start_period: periods[0], group_by: ['period', 'effective_category_major'], limit: 2000 })
  const previous = useReadContributions({ ...scope, period, baseline: 'previous_month', lists: 'monthly', limit: 1000 })
  const median = useReadContributions({ ...scope, period, baseline: 'median_of_recent_closed_months', lists: 'monthly', limit: 1000 })
  const opener = useRef<HTMLButtonElement | null>(null)

  const cells = cube.data?.data.rows ?? []
  const amounts = new Map(cells.map((row) => [JSON.stringify([row.period, row.effective_category_major ?? '']), row.amount]))
  const current = rankCategories(cells.filter((row) => row.period === period))
  const total = current.reduce((sum, row) => sum + row.amount, 0)
  const hasRefund = current.some((row) => row.amount < 0)
  const previousItems = new Map(previous.data?.data.items.map((item) => [item.category, item.change_amount]))
  const medianItems = new Map(median.data?.data.items.map((item) => [item.category, item.change_amount]))
  const incomplete = cube.data?.data.truncated === true
  const allCategories = [...new Set(cells.map((row) => row.effective_category_major ?? ''))]
  const rows: CategoryRow[] = allCategories.map((category) => {
    const series = periods.map((month) => observed.has(month) ? (amounts.get(JSON.stringify([month, category])) ?? 0) : null)
    const amount = series[series.length - 1]
    return { category, amounts: series, amount, share: !hasRefund && !incomplete && total > 0 && amount != null ? amount / total : null, medianDelta: medianItems.get(category) ?? null, previousDelta: previousItems.get(category) ?? null }
  }).sort((a, b) => Number(a.category === '기타') - Number(b.category === '기타')
    || (b.amount ?? 0) - (a.amount ?? 0) || a.category.localeCompare(b.category, 'ko'))
  const window = previous.data?.data.comparison
  const fallbackDates = periodDateRange(period)
  const dates = window?.target_start_date && window.target_end_date
    ? { start_date: window.target_start_date, end_date: window.target_end_date }
    : {
      ...fallbackDates,
      end_date: asOf?.startsWith(`${period}-`) ? asOf : fallbackDates.end_date,
    }

  function selectCategory(category: string, trigger: HTMLButtonElement) {
    opener.current = trigger
    onSelect(category)
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-category-detail-heading]')?.focus())
  }

  function closeCategory() {
    onSelect(null)
    requestAnimationFrame(() => opener.current?.focus())
  }

  return <div className="grid min-w-0 grid-cols-1 gap-4">
    {cube.isLoading || cube.error ? <QueryMessage loading={cube.isLoading} error={cube.error} retry={() => void cube.refetch()} /> : incomplete ? (
      <TitledCard title="6개월 카테고리 추이"><p role="status" className="text-sm text-warn">서버가 일부 카테고리를 반환하지 않아 추이와 비중 계산을 보류합니다.</p></TitledCard>
    ) : <CategoryTrend periods={periods} rows={rows} observed={observed} hasRefund={hasRefund} />}
    <WaterfallCard data={previous.data?.data} loading={previous.isLoading} error={previous.error} retry={() => void previous.refetch()} />
    {!cube.isLoading && !cube.error && !incomplete && <CategoryShare rows={current} total={total} observed={observed.has(period)} />}
    <div className={selected !== null ? 'grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]' : 'min-w-0'}>
      <TitledCard title="카테고리 비교" description="카테고리를 누르면 상세가 열립니다. 비교값을 제공하지 않는 항목은 ‘—’로 표시합니다.">
        <QueryMessage loading={median.isLoading} error={median.error} retry={() => void median.refetch()} />
        {incomplete && <p className="text-xs text-warn">집계가 잘려 표를 보류합니다.</p>}
        {!incomplete && rows.length > 0 ? <CategoryTable rows={rows} selected={selected} onSelect={selectCategory} />
          : !cube.isLoading && !cube.error && !incomplete && <p className="text-sm text-muted-foreground">자료 없음</p>}
      </TitledCard>
      {selected !== null && <CategoryDetail key={JSON.stringify([period, selected])} basis={basis} baseline={baseline} category={selected} periods={periods}
        amounts={rows.find((row) => row.category === selected)?.amounts ?? periods.map((month) => !incomplete && cube.data && observed.has(month) ? 0 : null)} dates={dates} onClose={closeCategory} />}
    </div>
  </div>
}
