import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Badge } from '../../components/ui/badge'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { formatNetWon } from '../../ds/format'
import { cn } from '../../lib/utils'
import type { CommitmentItem } from '../../types/readSurface'
import { formatPeriodKo } from '../analysis/periods'
import { TransactionIdRows } from '../transactions/TransactionRows'
import { adjustabilityText, burdenBasis, countText, editLink, endText, installmentRemainder, OBSERVATION_STYLE, OBSERVATION_TEXT, SHORT_OBSERVATION_TEXT } from './commitmentText'
import { Gap } from '../../ds/layout'

export function ObservationBadge({ item, short = false }: { item: CommitmentItem; short?: boolean }) {
  const { state } = item.observation
  const { variant, Icon } = OBSERVATION_STYLE[state]
  const text = short && SHORT_OBSERVATION_TEXT[state] !== OBSERVATION_TEXT[state]
    ? <><span className="sr-only">{OBSERVATION_TEXT[state]}</span><span aria-hidden="true">{SHORT_OBSERVATION_TEXT[state]}</span></>
    : OBSERVATION_TEXT[state]
  // 배지는 확인할 것이 있는 상태에만 쓴다.
  if (variant !== 'warn') return <span className="text-caption text-muted-foreground" title={OBSERVATION_TEXT[state]}>{text}</span>
  return <Badge variant="warn" title={OBSERVATION_TEXT[state]}><Icon className="size-3 shrink-0" aria-hidden="true" />{text}</Badge>
}

function ObservationBlock({ item }: { item: CommitmentItem }) {
  const [open, setOpen] = useState(false)
  const observation = item.observation
  const ids = observation.transaction_ids
  const unlinked = observation.state === 'unlinked_transaction_present'
  const help = observation.state === 'expected_not_observed'
    ? `연결된 거래가 기록에 없다는 뜻입니다. 지급하지 않았다는 뜻은 아닙니다. 해당 거래가 있으면 ${item.kind === 'recurring' ? '묶음의 거래처·카테고리·기간을' : '연결을'} 확인하세요.`
    : unlinked ? '할부로 표시됐지만 할부 계획에 연결되지 않은 거래입니다. 연결은 사람이 확인한 뒤에만 합니다.' : undefined
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption">
        <span className="text-muted-foreground">{observation.period ? formatPeriodKo(observation.period) : '이 달'}</span>
        <ObservationBadge item={item} />
        {observation.state !== 'expected_not_observed' && <span className="text-muted-foreground">{observation.reason_label}</span>}
        <InfoTooltip label={OBSERVATION_TEXT[observation.state]} content={observation.state === 'expected_not_observed'
          ? [observation.reason_label, help].filter(Boolean).join(' ') : help} />
        {observation.observed_transaction_count > 0
          ? <span className="tnum">{formatNetWon(observation.observed_amount)}<Gap />{observation.observed_transaction_count}건</span> : null}
        {ids.length > 0 ? (
          <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="inline-flex items-center gap-1 font-medium text-transfer hover:underline">
            {unlinked ? `연결 미확인 거래 ${ids.length}건 보기` : `연결된 거래 ${ids.length}건 보기`}
            <ArrowRight className={cn('size-3', open && 'rotate-90')} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {open && ids.length > 0 ? (
        <div className="mt-2 space-y-1.5">
          <TransactionIdRows ids={ids} caption={`${item.name} ${unlinked ? '연결 미확인' : '연결된'} 거래`} />
          {unlinked ? <Link to="/cleanup/installments?linked=unlinked" className="text-caption text-transfer hover:underline">할부 연결에서 연결하기</Link> : null}
        </div>
      ) : null}
    </div>
  )
}

export function CommitmentDetails({ item, id }: { item: CommitmentItem; id: string }) {
  const link = editLink(item)
  const remainder = installmentRemainder(item)
  const rows: Array<[string, string]> = [
    ['월 부담 근거', burdenBasis(item)],
    ['조정 가능성', adjustabilityText(item)],
    ['남은 회차와 종료 시점', `${countText(item)}, ${endText(item)}`],
    ['주기', item.cycle ? item.cycle_label : '주기 기록 없음'],
  ]
  const schedule = item.history?.schedule
  if (schedule) rows.push(['칸 기준', schedule.basis_label])
  if (schedule && item.kind === 'loan' && schedule.slots.length > 0) {
    const { linked, before_records: before } = schedule.counts_by_state
    rows.push(['기간', [`전체 ${schedule.total_count}개월 중 ${schedule.elapsed_count}개월 지남`, `상환 거래 연결 ${linked ?? 0}개월`, before ? `거래 기록 시작 전 ${before}개월` : null].filter(Boolean).join(', ')])
  }
  if (remainder) rows.push(['남은 금액 (계산값)', remainder])
  return (
    <section id={id} aria-label={`${item.name} 상세`} className="grid gap-3 border-t border-ui-border bg-bg-side px-4 py-4 md:px-[18px]">
      <dl className="grid gap-x-8 gap-y-2.5 text-label md:grid-cols-2">
        {rows.map(([label, value]) => <div key={label}><dt className="text-caption text-muted-foreground">{label}</dt><dd className="tnum">{value}</dd></div>)}
      </dl>
      <ObservationBlock item={item} />
      <Link to={link.to} className="inline-flex w-fit items-center gap-1 text-label font-medium text-transfer hover:underline">
        {link.label}<ArrowRight className="size-3.5" aria-hidden="true" />
      </Link>
    </section>
  )
}
