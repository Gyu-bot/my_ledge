import { useReadContributions, useReadSpendCube } from '../../hooks/useMetrics'
import type { BaselineMethod } from '../../types/metrics'
import { Figures, FiguresSkeleton, Panel, Section } from '../../ds/layout'
import { ChartSkeleton, RowsSkeleton } from '../../ds/Skeleton'
import { formatDateKo, lastMonths, periodDateRange } from '../analysis/periods'
import { QueryMessage } from './AnalysisPrimitives'
import { CategoryTrend } from './CategoryCharts'
import { CategoryDetail } from './CategoryDetail'
import { CategoryRows, type CategoryRow } from './CategoryRows'
import { WaterfallCard } from './WaterfallCard'
import { baselineName, categoryColors, categoryLabel, cubeParams, percent, rankCategories, signedWon, won, type AnalysisBasis } from './analysisModel'

const ONE_OFF_NOTE = { exclude: '일회성 제외', include: '일회성 포함', only: '일회성만' } as const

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
  const changes = useReadContributions({ ...scope, period, baseline, lists: 'monthly', limit: 1000 })

  const cells = cube.data?.data.rows ?? []
  const amounts = new Map(cells.map((row) => [JSON.stringify([row.period, row.effective_category_major ?? '']), row.amount]))
  const current = rankCategories(cells.filter((row) => row.period === period))
  const total = current.reduce((sum, row) => sum + row.amount, 0)
  const hasRefund = current.some((row) => row.amount < 0)
  const change = changes.data?.data
  const deltas = new Map(change?.items.map((item) => [item.category, item.change_amount]))
  const incomplete = cube.data?.data.truncated === true
  // 주소로 열린 카테고리는 최근 6개월에 기록이 없어도 자기 행을 갖는다.
  const categories = new Set([...cells.map((row) => row.effective_category_major ?? ''), ...(selected !== null ? [selected] : [])])
  const rows: CategoryRow[] = [...categories].map((category) => {
    const series = periods.map((month) => observed.has(month) ? (amounts.get(JSON.stringify([month, category])) ?? 0) : null)
    const amount = series[series.length - 1]
    return { category, amounts: series, amount, share: !hasRefund && !incomplete && total > 0 && amount != null ? amount / total : null, delta: deltas.get(category) ?? null }
  }).sort((a, b) => Number(a.category === '기타') - Number(b.category === '기타')
    || (b.amount ?? 0) - (a.amount ?? 0) || a.category.localeCompare(b.category, 'ko'))
  const colors = categoryColors(rows)
  const comparison = change?.comparison
  const elapsed = comparison?.partial_month_handling === 'same_elapsed_days'
  const base = baselineName(baseline, elapsed)
  const fallbackDates = periodDateRange(period)
  const dates = comparison?.target_start_date && comparison.target_end_date
    ? { start_date: comparison.target_start_date, end_date: comparison.target_end_date }
    : { ...fallbackDates, end_date: asOf?.startsWith(`${period}-`) ? asOf : fallbackDates.end_date }
  const month = `${Number(period.slice(5))}월`
  const observedNow = observed.has(period)
  const top = current.filter((row) => row.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 3)
  const topNote = !hasRefund && total > 0 && top.length === 3
    ? `상위 3개(${top.map((row) => categoryLabel(row.category)).join(', ')})가 ${percent(top.reduce((sum, row) => sum + row.amount, 0) / total)}입니다.` : null

  function openFromChart(category: string) {
    onSelect(category)
    requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>('[data-category-row]')].find((element) => element.dataset.categoryRow === category)
      row?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
      row?.focus({ preventScroll: true })
    })
  }

  const color = selected === null ? '' : colors.get(selected) ?? 'var(--ds-chart-axis)'
  return <>
    {changes.isLoading ? <FiguresSkeleton labels={[`${month}에 나간 돈`, base, '차이']} /> : changes.error ? <QueryMessage error={changes.error} retry={() => void changes.refetch()} /> : <Figures label={`${month} 지출 비교`} items={[
      { label: elapsed ? `${month} ${Number(dates.end_date.slice(8))}일까지 나간 돈` : `${month}에 나간 돈`, value: observedNow ? won(change?.target_total) : '자료 없음', note: `${ONE_OFF_NOTE[basis.one_off]}${basis.spend_scope === 'living' ? ', 대출 빼고' : ''}` },
      { label: base, value: won(change?.baseline_total), note: comparison?.baseline_method === 'median_of_recent_closed_months' ? `기록이 있는 ${comparison.baseline_month_count}개월` : '비교 기준' },
      { label: '차이', value: change?.change_total == null ? '—' : signedWon(change.change_total), note: change?.change_total == null ? '견줄 자료 없음' : change.change_total > 0 ? '기준보다 많이 나감' : change.change_total < 0 ? '기준보다 적게 나감' : '기준과 같음' },
    ]} />}
    <div className="grid gap-7 md:gap-8 xl:grid-cols-2 xl:gap-4 [&>*]:min-w-0 [&>section]:content-start">
      {cube.isLoading ? <Section title="6개월 구성"><Panel className="p-4 md:p-5"><ChartSkeleton height={340} /></Panel></Section> : cube.error ? <QueryMessage error={cube.error} retry={() => void cube.refetch()} /> : incomplete ? (
        <Section title="6개월 구성"><Panel className="p-5"><p role="status" className="text-label text-warn">서버가 일부 카테고리를 돌려주지 않아 구성과 비중을 표시하지 않습니다.</p></Panel></Section>
      ) : <CategoryTrend periods={periods} rows={rows} observed={observed} hasRefund={hasRefund} colors={colors} onSelect={openFromChart} />}
      <WaterfallCard data={change} loading={changes.isLoading} error={changes.error} retry={() => void changes.refetch()} />
    </div>
    {hasRefund && <p role="note" className="-mb-3 text-caption text-muted-foreground">돌려받은 돈이 쓴 돈보다 많은(음수) 카테고리가 있어 비중을 비워 두고 금액만 보입니다.</p>}
    {incomplete ? <Section title="카테고리와 거래처"><Panel className="p-5 text-label text-warn">집계가 일부만 와서 목록을 표시하지 않습니다.</Panel></Section>
      : rows.length > 0 ? <CategoryRows rows={rows} periods={periods} colors={colors} baseName={base} selected={selected} topNote={topNote} onToggle={(category) => onSelect(selected === category ? null : category)}
        detail={selected !== null && <CategoryDetail key={JSON.stringify([period, selected])} basis={basis} baseline={baseline} category={selected} dates={dates} color={color} />} />
        : cube.isLoading ? <Section title="카테고리와 거래처"><RowsSkeleton rows={8} height={65} /></Section> : !cube.error && <Section title="카테고리와 거래처"><Panel className="p-5 text-label text-muted-foreground">{formatDateKo(dates.start_date)}부터 나간 돈이 없습니다.</Panel></Section>}
  </>
}
