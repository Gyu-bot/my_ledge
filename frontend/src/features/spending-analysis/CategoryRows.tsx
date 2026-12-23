import type { ReactNode } from 'react'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { categoryIcon } from '../../ds/categoryIcon'
import { formatWon } from '../../ds/format'
import { IconCircle, Panel, Section } from '../../ds/layout'
import { cn } from '../../lib/utils'
import { useViewParam } from '../../hooks/useViewParam'
import { categoryLabel, percent, won, type CategorySeries } from './analysisModel'

export interface CategoryRow extends CategorySeries {
  amount: number | null
  share: number | null
  /** 고른 비교 기준과의 차이. 서버가 주지 않으면 null. */
  delta: number | null
}

const GRID = 'lg:grid-cols-[minmax(0,1.5fr)_130px_minmax(0,1.5fr)_120px_150px]'
const SORTS = [{ value: 'amount', label: '금액순' }, { value: 'delta', label: '차이순' }, { value: 'name', label: '이름순' }] as const
type Sort = typeof SORTS[number]['value']

function sorted(rows: CategoryRow[], sort: Sort) {
  if (sort === 'amount') return rows
  return rows.slice().sort((a, b) => sort === 'name' ? categoryLabel(a.category).localeCompare(categoryLabel(b.category), 'ko')
    : Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0))
}

export function DeltaText({ amount, className }: { amount: number | null | undefined; className?: string }) {
  return <span className={cn('tnum whitespace-nowrap', className)}>
    {amount == null ? '—' : amount === 0 ? '같음' : <><span aria-hidden="true" className="mr-0.5 text-micro">{amount > 0 ? '▲' : '▼'}</span>{formatWon(amount)} {amount > 0 ? '많음' : '적음'}</>}
  </span>
}

/** 6개월 작은 막대. 고른 달만 카테고리 색이고, 자료 없는 달은 빗금이다. */
function MiniBars({ periods, amounts, color }: { periods: string[]; amounts: CategorySeries['amounts']; color: string }) {
  const max = Math.max(1, ...amounts.map((amount) => amount ?? 0))
  return <span role="img" aria-label={amounts.map((amount, index) => `${Number(periods[index].slice(5))}월 ${won(amount)}`).join(', ')} className="flex h-8 items-end gap-[3px]">
    {amounts.map((amount, index) => <i key={periods[index]} aria-hidden="true" className={cn('min-w-0 flex-1 rounded-[3px]', amount == null && 'cell-missing h-full')}
      style={amount == null ? undefined : { height: `${Math.max(amount / max * 100, 3)}%`, ...(index === amounts.length - 1 ? { background: color } : { background: 'var(--ds-chart-in)' }) }} />)}
  </span>
}

export function CategoryRows({ rows, periods, colors, baseName, selected, onToggle, detail, topNote }: {
  rows: CategoryRow[]
  periods: string[]
  colors: Map<string, string>
  baseName: string
  selected: string | null
  onToggle: (category: string) => void
  detail: ReactNode
  topNote?: string | null
}) {
  const [sort, setSort] = useViewParam<Sort>('sort', ['amount', 'delta', 'name'], 'amount')
  const maxShare = Math.max(0.0001, ...rows.map((row) => row.share ?? 0))
  const month = `${Number(periods[periods.length - 1].slice(5))}월`
  return <Section title="카테고리와 거래처" description={`누르면 거래처와 거래가 열립니다.${topNote ? ` ${topNote}` : ''}`}
    action={<SegmentedControl ariaLabel="카테고리 정렬" options={SORTS} value={sort} onChange={setSort} />}>
    <Panel>
      <div aria-hidden="true" className={cn('hidden gap-x-5 border-b border-ui-border bg-muted/50 px-4 py-2 text-caption text-muted-foreground lg:grid', GRID)}>
        <span>카테고리</span><span>6개월</span><span>비중</span><span className="text-right">{month}</span><span className="text-right">{baseName}보다</span>
      </div>
      <ul aria-label="카테고리 비교">
        {sorted(rows, sort).map((row) => {
          const open = selected === row.category
          const label = categoryLabel(row.category)
          const color = colors.get(row.category) ?? 'var(--ds-chart-axis)'
          return <li key={row.category} className="border-t border-ui-border first:border-t-0">
            <button type="button" data-category-row={row.category} aria-expanded={open} aria-label={`${label} ${won(row.amount)}${row.delta == null ? '' : row.delta === 0 ? `, ${baseName}과 같음` : `, ${baseName}보다 ${formatWon(row.delta)} ${row.delta > 0 ? '많음' : '적음'}`}`} onClick={() => onToggle(row.category)}
              className={cn('grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 px-4 py-2.5 text-left hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', GRID, open && 'bg-accent-bg hover:bg-accent-bg')}>
              <span className="row-span-2 flex min-w-0 items-center gap-3 lg:row-span-1"><IconCircle icon={categoryIcon(row.category)} /><span className="min-w-0 break-words text-label font-semibold">{label}</span></span>
              <span className="hidden lg:block"><MiniBars periods={periods} amounts={row.amounts} color={color} /></span>
              <span className="hidden grid-cols-[minmax(0,1fr)_44px] items-center gap-2.5 lg:grid">
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">{row.share != null && <i className="block h-full rounded-full bg-cell-past" style={{ width: `${Math.max(row.share, 0) / maxShare * 100}%` }} />}</span>
                <span className="tnum text-right text-caption text-muted-foreground">{percent(row.share)}</span>
              </span>
              <span className="tnum text-right text-label font-semibold">{won(row.amount)}</span>
              <DeltaText amount={row.delta} className="col-start-2 text-right text-caption text-text-secondary lg:col-start-auto" />
            </button>
            {open && detail}
          </li>
        })}
      </ul>
    </Panel>
  </Section>
}
