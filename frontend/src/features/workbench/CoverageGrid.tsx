import { CellTips } from '../../ds/layout'
import { cn } from '../../lib/utils'
import type { ReadPeriodState } from '../../types/readSurface'
import { formatPeriodKo } from '../analysis/periods'
import { isPartialMonth, partialMonthText } from './coverageText'

const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))
const shade = (ratio: number) => `color-mix(in srgb, var(--ds-accent-fg) ${Math.round(8 + 42 * ratio)}%, var(--ds-bg-surface))`

/** 해마다 한 줄, 달마다 한 칸. 숫자가 거래 건수이고 진하기는 보조다. */
export function CoverageGrid({ periods }: { periods: ReadPeriodState[] }) {
  const byPeriod = new Map(periods.map((period) => [period.period, period]))
  const years = [...new Set(periods.map((period) => period.period.slice(0, 4)))].sort()
  const max = Math.max(1, ...periods.map((period) => period.transaction_count))
  const empty = periods.filter((period) => period.transaction_count === 0)
  const partial = periods.filter(isPartialMonth)
  const summary = `거래가 있는 달 ${periods.length - empty.length}개`
    + (empty.length ? `, 거래가 0건인 달 ${empty.map((period) => formatPeriodKo(period.period)).join('·')}` : '')
    + (partial.length ? `, 일부만 기록된 달 ${partial.map((period) => formatPeriodKo(period.period)).join('·')}` : '')
  const row = 'grid grid-cols-[34px_repeat(12,minmax(0,1fr))] items-center gap-[3px] md:grid-cols-[44px_repeat(12,minmax(0,1fr))] md:gap-1'
  return (
    <CellTips className="grid gap-2">
      <div role="img" aria-label={summary} className="grid gap-1.5 md:gap-2">
        <div className={cn(row, 'tnum text-center text-micro text-muted-foreground')}><span />{MONTHS.map((month) => <span key={month}>{Number(month)}</span>)}</div>
        {years.map((year) => (
          <div key={year} className={row}>
            <span className="tnum text-micro text-muted-foreground md:text-caption">{year}</span>
            {MONTHS.map((month) => {
              const item = byPeriod.get(`${year}-${month}`)
              const base = 'tnum grid h-7 min-w-0 place-items-center rounded-[4px] text-[10px] text-foreground md:h-[30px] md:text-caption'
              if (!item) return <i key={month} className={cn(base, 'cell-empty opacity-50')} />
              const name = formatPeriodKo(item.period)
              if (item.transaction_count === 0) return <i key={month} data-tip={`${name} · 거래 0건, 빠졌는지 확인 필요`} className={cn(base, 'cell-missing')} />
              const part = isPartialMonth(item)
              return <span key={month} data-tip={`${name} · 거래 ${item.transaction_count}건${part ? ` · ${partialMonthText(item)}` : ''}`}
                className={cn(base, part && 'shadow-[inset_0_0_0_1.5px_var(--ds-accent-fg)]')} style={{ background: shade(item.transaction_count / max) }}>{item.transaction_count}</span>
            })}
          </div>
        ))}
      </div>
      <ul aria-label="칸 색 설명" className="flex flex-wrap gap-x-4 gap-y-1 pt-1.5 text-caption text-muted-foreground">
        <li className="flex items-center gap-1.5"><i aria-hidden="true" className="h-3 w-3.5 rounded-[3px]" style={{ background: shade(0.1) }} />적음</li>
        <li className="flex items-center gap-1.5"><i aria-hidden="true" className="h-3 w-3.5 rounded-[3px]" style={{ background: shade(1) }} />많음</li>
        {partial.length ? <li className="flex items-center gap-1.5"><i aria-hidden="true" className="h-3 w-3.5 rounded-[3px] shadow-[inset_0_0_0_1.5px_var(--ds-accent-fg)]" />일부만 기록</li> : null}
        {empty.length ? <li className="flex items-center gap-1.5"><i aria-hidden="true" className="cell-missing h-3 w-3.5 rounded-[3px]" />! 거래 0건, 빠졌는지 확인 필요</li> : null}
      </ul>
    </CellTips>
  )
}
