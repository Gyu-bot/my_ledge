import { Fragment } from 'react'
import { ChevronRight, CircleHelp, CreditCard, Landmark, Repeat, SlidersHorizontal, ArrowLeftRight, Wallet, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { formatNetWon } from '../../ds/format'
import { IconCircle, Panel } from '../../ds/layout'
import type { ReadHygieneSummaryResponse } from '../../types/readSurface'

type Item = ReadHygieneSummaryResponse['data']['items'][number]

const KIND: Record<Item['key'], { icon: LucideIcon; text: string }> = {
  adjustability_undecided: { icon: SlidersHorizontal, text: '보호인지 조정 가능인지 정하지 않은 지출' },
  uncategorized_major: { icon: CircleHelp, text: '대분류가 비어 있는 지출' },
  installment_link_unconfirmed: { icon: CreditCard, text: '할부 계획과 이어지지 않은 거래' },
  recurring_confirmation_pending: { icon: Repeat, text: '주기나 금액을 아직 확인하지 않은 묶음' },
  transfer_purpose_undecided: { icon: ArrowLeftRight, text: '투자·저축·계좌 이동 중 정하지 않은 이체' },
  loan_repayment_metadata_missing: { icon: Landmark, text: '월 상환액이나 상환 방식이 비어 있는 대출' },
  asset_liquidity_metadata_missing: { icon: Wallet, text: '비상금 계산에 넣을지 정하지 않은 자산' },
}

/** 정리할 것 목록. 같은 거래가 여러 줄에 들어갈 수 있어 합계를 내지 않는다. */
export function HygieneList({ items }: { items: Item[] }) {
  const open = items.filter((item) => item.count > 0)
  const done = items.filter((item) => item.count === 0)
  return (
    <div className="grid gap-2.5">
      {open.length > 0 ? (
        <Panel>
          <ul aria-label="정리할 것" className="grid gap-px bg-border lg:grid-cols-2 lg:[&>li:last-child:nth-child(odd)]:col-span-2">
            {open.map((item) => {
              const kind = KIND[item.key]
              return (
                <li key={item.key} className="relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-3 bg-card px-4 py-3.5 hover:bg-bg-hover">
                  <div className="flex min-w-0 items-center gap-3">
                    <IconCircle icon={kind.icon} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-0.5">
                        <Link to={item.route} className="break-keep text-label font-semibold after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring">{item.label}</Link>
                        <span className="relative z-[1]"><InfoTooltip label={item.label} content={[item.description, item.amount_basis, `기준일 ${item.as_of ?? '자료 없음'}`].filter(Boolean).join(' · ')} /></span>
                      </div>
                      <p className="text-caption text-muted-foreground">{kind.text}</p>
                    </div>
                  </div>
                  <div className="tnum text-right">
                    <p className="text-label font-semibold">{item.count.toLocaleString('ko-KR')}{item.unit_label}</p>
                    <p className="text-caption text-muted-foreground">{item.amount != null ? formatNetWon(item.amount) : '금액 없음'}</p>
                    {item.gross_amount != null && item.gross_amount !== item.amount ? <p className="text-micro text-muted-foreground">총액 {formatNetWon(item.gross_amount)}</p> : null}
                  </div>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                </li>
              )
            })}
          </ul>
        </Panel>
      ) : <Panel className="p-5 text-label text-muted-foreground">{items.length ? '지금 정리할 것이 없습니다.' : '표시할 정리 항목이 없습니다.'}</Panel>}
      {done.length > 0 ? (
        <p className="text-caption text-muted-foreground">0건인 항목: {done.map((item, index) => <Fragment key={item.key}>{index > 0 ? ', ' : ''}<Link to={item.route} className="underline-offset-2 hover:text-foreground hover:underline">{item.label}</Link></Fragment>)}</p>
      ) : null}
    </div>
  )
}
