import { ChevronRight, CircleHelp, CreditCard, Landmark, Repeat, SlidersHorizontal, ArrowLeftRight, Wallet, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { formatNetWon } from '../../ds/format'
import { IconCircle, Panel } from '../../ds/layout'
import type { ReadHygieneSummaryResponse } from '../../types/readSurface'

type Item = ReadHygieneSummaryResponse['data']['items'][number]

const ICON: Record<Item['key'], LucideIcon> = {
  adjustability_undecided: SlidersHorizontal,
  uncategorized_major: CircleHelp,
  installment_link_unconfirmed: CreditCard,
  recurring_confirmation_pending: Repeat,
  transfer_purpose_undecided: ArrowLeftRight,
  loan_repayment_metadata_missing: Landmark,
  asset_liquidity_metadata_missing: Wallet,
}

/** 정리할 것 목록. 같은 거래가 여러 줄에 들어갈 수 있어 합계를 내지 않는다. */
export function HygieneList({ items }: { items: Item[] }) {
  const open = items.filter((item) => item.count > 0)
  if (open.length === 0) return <Panel className="p-5 text-label text-muted-foreground">지금 정리할 것이 없습니다.</Panel>
  return (
    <Panel>
      <ul aria-label="정리할 것" className="grid gap-px bg-border lg:grid-cols-2 lg:[&>li:last-child:nth-child(odd)]:col-span-2">
        {open.map((item) => (
          <li key={item.key} className="relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-3 bg-card px-4 py-3.5 hover:bg-bg-hover">
            <div className="flex min-w-0 items-center gap-3">
              <IconCircle icon={ICON[item.key]} />
              <div className="flex min-w-0 items-center gap-0.5">
                <Link to={item.route} className="break-keep text-label font-semibold after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring">{item.label}</Link>
                <span className="relative z-[1]"><InfoTooltip label={item.label} content={[item.description, item.amount_basis, `기준일 ${item.as_of ?? '자료 없음'}`].filter(Boolean).join(' ')} /></span>
              </div>
            </div>
            <div className="tnum text-right">
              <p className="text-label font-semibold">{item.count.toLocaleString('ko-KR')}{item.unit_label}</p>
              {item.amount != null ? <p className="text-caption text-muted-foreground">{formatNetWon(item.amount)}</p> : null}
            </div>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </li>
        ))}
      </ul>
    </Panel>
  )
}
