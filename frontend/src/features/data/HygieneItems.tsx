import { Link } from 'react-router-dom'
import { PopoverClose } from '../../components/ui/popover'
import { formatNetWon } from '../../ds/format'
import { cn } from '../../lib/utils'
import type { ReadHygieneSummaryResponse } from '../../types/readSurface'

type Items = ReadHygieneSummaryResponse['data']['items']

export function HygieneItems({ items, inPopover = false }: { items: Items; inPopover?: boolean }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">표시할 정리 항목이 없습니다.</p>
  return (
    <ul className={cn('grid gap-2 text-sm', !inPopover && 'sm:grid-cols-2 2xl:grid-cols-3')}>
      {items.map((item) => {
        const link = <Link to={item.route} className="break-words font-medium text-transfer hover:underline">{item.label}</Link>
        return (
          <li key={item.key} className="min-w-0 rounded-md border border-ui-border p-2.5">
            <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
              {inPopover ? <PopoverClose asChild>{link}</PopoverClose> : link}
              <span className="tnum font-semibold">{item.count.toLocaleString('ko-KR')} {item.unit_label}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">기준일 {item.as_of ?? '자료 없음'}</p>
            {item.amount != null || item.gross_amount != null ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {item.amount != null ? formatNetWon(item.amount) : null}
                {item.gross_amount != null && item.gross_amount !== item.amount ? ` · 총액 ${formatNetWon(item.gross_amount)}` : null}
                {item.amount_basis ? ` · ${item.amount_basis}` : null}
              </p>
            ) : null}
            {!inPopover && <p className="mt-0.5 break-words text-xs text-muted-foreground">{item.description}</p>}
          </li>
        )
      })}
    </ul>
  )
}
