import { formatNetWon } from '../../ds/format'
import { CellTips } from '../../ds/layout'
import { ChartSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { useSpendingReferences } from '../../hooks/useSpendingLimits'
import { cn } from '../../lib/utils'
import type { LimitComparison } from '../../types/spendingLimits'
import { formatPeriodKo, lastMonths } from '../analysis/periods'
import { limitTargetKey, type LimitTarget } from './limitText'

function monthText(period: string, item: LimitComparison | undefined) {
  if (!item || item.actual_amount == null) return `${formatPeriodKo(period)} 자료 없음`
  const spent = `${formatPeriodKo(period)} 나간 돈 ${formatNetWon(item.actual_amount)}`
  if (item.limit_amount == null) return `${spent}, 한도 없음`
  const over = item.difference_amount != null && item.difference_amount > 0
  return `${spent}, 한도 ${formatNetWon(item.limit_amount)}${over ? ' 초과' : ''}`
}

/** 한 대상의 최근 마감월 6개와 그 달의 한도. 가로선은 달마다 그때 적용된 한도다. */
export function LimitMonths({ target, lastClosed }: { target: LimitTarget; lastClosed: string }) {
  const periods = lastMonths(lastClosed, 6)
  const results = useSpendingReferences(periods)
  const failed = results.find((result) => result.error)
  if (failed) return <ErrorState message="달마다 나간 돈을 불러오지 못했습니다" onRetry={() => results.forEach((result) => { if (result.error) void result.refetch() })} />
  if (results.some((result) => result.isLoading)) return <ChartSkeleton height={214} />
  const months = periods.map((period, index) => ({
    period,
    item: results[index]?.data?.data.comparisons.find((row) => limitTargetKey(row.target_kind, row.target_value) === target.key),
  }))
  const max = Math.max(1, ...months.flatMap(({ item }) => [item?.actual_amount ?? 0, item?.limit_amount ?? 0]))
  const share = (amount: number) => `${Math.max(0, amount) / max * 100}%`
  return (
    <CellTips>
      <div role="img" aria-label={`${target.name} 최근 6개월과 한도. ${months.map(({ period, item }) => monthText(period, item)).join('. ')}`} className="tnum text-caption text-muted-foreground">
        <div className="flex h-[190px] border-b border-input pt-6">
          {months.map(({ period, item }) => {
            const over = item?.difference_amount != null && item.difference_amount > 0
            return (
              <div key={period} data-tip={monthText(period, item)} className="relative min-w-0 flex-1">
                {item?.actual_amount == null ? <i className="cell-empty absolute bottom-1 left-1/2 h-3 w-[56%] max-w-11 -translate-x-1/2 rounded-[3px]" /> : (
                  <i data-period={period} data-over={over || undefined} className={cn('absolute bottom-0 left-1/2 w-[56%] max-w-11 -translate-x-1/2 rounded-t-[4px]', over ? 'bg-accent' : 'bg-cell-past')} style={{ height: share(item.actual_amount) }}>
                    {over ? <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap font-medium not-italic text-warn">초과</span> : null}
                  </i>
                )}
                {item?.limit_amount != null ? <b className="absolute inset-x-0 h-[1.5px] bg-foreground" style={{ bottom: share(item.limit_amount) }} /> : null}
              </div>
            )
          })}
        </div>
        <div className="flex pt-1.5">{months.map(({ period }) => <span key={period} className="flex-1 text-center">{Number(period.slice(5))}월</span>)}</div>
      </div>
    </CellTips>
  )
}
