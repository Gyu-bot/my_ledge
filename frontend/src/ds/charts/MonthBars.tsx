import { cn } from '../../lib/utils'
import { formatNetWon } from '../format'
import { CellTips } from '../layout'
import { axisWon } from '../ticks'

export interface MonthBarPoint { period: string; amount: number | null }

function monthText(period: string) {
  const [year, month] = period.split('-').map(Number)
  return `${year}년 ${month}월`
}

/** 달마다 막대 하나. 색으로 강조하는 달은 하나뿐이고, 기록이 없는 달은 0으로 그리지 않는다. */
export function MonthBars({ points, name, highlight, solid = false, className }: {
  points: MonthBarPoint[]
  /** 읽기 도구에 들려줄 그래프 이름 */
  name: string
  highlight?: string
  /** 띄엄띄엄 있는 막대라 모두 진하게 그린다 */
  solid?: boolean
  className?: string
}) {
  const max = Math.max(1, ...points.map((point) => point.amount ?? 0))
  const spoken = points.map((point) => `${monthText(point.period)} ${point.amount == null ? '자료 없음' : formatNetWon(point.amount)}`).join(', ')
  return (
    <CellTips>
      <div role="img" aria-label={`${name}. ${spoken}`} className="tnum text-micro text-muted-foreground">
        <div className={cn('flex h-[120px] items-end gap-1 border-b border-input', className)}>
          {points.map((point) => (
            <div key={point.period} data-tip={`${monthText(point.period)} ${point.amount == null ? '자료 없음' : formatNetWon(point.amount)}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
              {point.amount ? <span className={cn('whitespace-nowrap pb-0.5', points.length > 6 && 'hidden sm:block')}>{axisWon(point.amount)}</span> : null}
              {point.amount == null ? <i className="cell-empty mb-1 h-3 w-[56%] max-w-9 rounded-[3px]" />
                : <i data-period={point.period} className={cn('w-[56%] max-w-9 rounded-t-[4px]', solid || point.period === highlight ? 'bg-accent' : 'bg-cell-past')} style={{ height: point.amount > 0 ? `max(2px, calc((100% - 20px) * ${point.amount / max}))` : 0 }} />}
            </div>
          ))}
        </div>
        <div className="flex gap-1 pt-1">
          {points.map((point) => <span key={point.period} className="min-w-0 flex-1 whitespace-nowrap text-center">{Number(point.period.slice(5))}<span className="hidden sm:inline">월</span></span>)}
        </div>
      </div>
    </CellTips>
  )
}
