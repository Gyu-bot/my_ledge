import { useId, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge } from '../../components/ui/badge'
import { formatNetWon } from '../../ds/format'
import { CELL_CLASS, type CellTone } from '../../ds/cells'
import { Gap, CellStrip, CellTips, IconCircle, Legend, Meta, Panel } from '../../ds/layout'
import { rowClick } from '../../ds/rowClick'
import { cn } from '../../lib/utils'
import type { CommitmentItem, CommitmentSchedule, ScheduleSlotState } from '../../types/readSurface'
import { formatDateKo, formatPeriodKo, lastMonths } from '../analysis/periods'
import { CommitmentDetails, ObservationBadge } from './CommitmentDetails'
import { burdenText, commitmentIcon, inheritedAdjustability, KIND_TEXT, repaymentText, SLOT_TONE, slotText } from './commitmentText'

const SLOT_ORDER: ScheduleSlotState[] = ['linked', 'before_records', 'not_linked', 'undetermined', 'remaining']

/** 이름 줄. 누르면 근거와 연결된 거래를 펼친다. */
function Title({ item, sub, open, onToggle, controls }: { item: CommitmentItem; sub: ReactNode; open: boolean; onToggle: () => void; controls: string }) {
  const rate = item.kind === 'loan' ? item.loan_interest_rate : null
  return (
    <div className="flex min-w-0 items-center gap-3">
      <IconCircle icon={commitmentIcon(item)} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button type="button" aria-expanded={open} aria-controls={open ? controls : undefined} aria-label={`${item.name} 약정 상세`} onClick={onToggle} className="flex max-w-full items-center gap-1 rounded-sm text-left text-label font-semibold hover:underline">
            <span className="min-w-0 break-words">{item.name}</span>
            <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform duration-fast', open && 'rotate-180')} />
          </button>
          {rate != null ? <Badge className="tnum rounded-sm bg-muted px-1.5 py-0.5 font-medium text-foreground">연 {rate.toLocaleString('ko-KR', { maximumFractionDigits: 3 })}%</Badge> : null}
        </div>
        <div className="text-caption text-muted-foreground">{sub}</div>
        {item.lifecycle !== 'active' || item.needs_attribute_confirmation ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {item.lifecycle !== 'active' ? <Badge>{item.lifecycle === 'ended' ? '끝남' : '상태 확인 불가'}</Badge> : null}
            {item.needs_attribute_confirmation ? <Badge variant="warn">확인 필요</Badge> : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function useDisclosure() {
  const [open, setOpen] = useState(false)
  return { open, toggle: () => setOpen((value) => !value), id: useId() }
}

function YearBlock({ years, cells, continued = false }: { years: number[]; continued?: boolean; cells: Map<string, { state: ScheduleSlotState }> }) {
  return (
    <div className="min-w-0">
      <div className={cn('grid-cols-[36px_repeat(12,minmax(0,1fr))] gap-[3px] pb-1 text-center text-[11px] leading-4 text-muted-foreground', continued ? 'hidden md:grid' : 'grid')}>
        <span />{Array.from({ length: 12 }, (_, month) => <span key={month}>{month + 1}</span>)}
      </div>
      {years.map((year) => (
        <div key={year} className="tnum grid grid-cols-[36px_repeat(12,minmax(0,1fr))] items-center gap-[3px] pb-1 text-micro text-muted-foreground">
          <span>{year}</span>
          {Array.from({ length: 12 }, (_, month) => {
            const period = `${year}-${String(month + 1).padStart(2, '0')}`
            const cell = cells.get(period)
            return <i key={month} data-state={cell?.state} data-tip={cell ? `${year}년 ${month + 1}월, ${slotText(cell.state, 'month')}` : undefined}
              className={cn('h-[15px] rounded-[3px]', cell ? CELL_CLASS[SLOT_TONE[cell.state]] : 'invisible')} />
          })}
        </div>
      ))}
    </div>
  )
}

/** 대출 전체 기간을 해마다 한 줄, 달마다 한 칸으로 나눈다. */
function LoanGrid({ item, schedule }: { item: CommitmentItem; schedule: CommitmentSchedule }) {
  const cells = new Map(schedule.slots.flatMap((slot) => slot.period ? [[slot.period, slot] as const] : []))
  const first = Number(schedule.first_period?.slice(0, 4))
  const last = Number(schedule.last_period?.slice(0, 4))
  const years = Array.from({ length: last - first + 1 }, (_, index) => first + index)
  const half = years.length > 6 ? Math.ceil(years.length / 2) : years.length
  const counts = SLOT_ORDER.filter((state) => schedule.counts_by_state[state])
    .map((state) => `${slotText(state, 'month')} ${schedule.counts_by_state[state]}개월`).join(', ')
  return (
    <CellTips>
      <div role="img" aria-label={`${item.name} 전체 ${schedule.total_count}개월 중 ${schedule.elapsed_count}개월 지남. ${counts}`} className={cn('grid min-w-0 content-start gap-x-[30px]', half < years.length && 'md:grid-cols-2')}>
        <YearBlock years={years.slice(0, half)} cells={cells} />
        {half < years.length ? <YearBlock continued years={years.slice(half)} cells={cells} /> : null}
      </div>
    </CellTips>
  )
}

const UNAVAILABLE_TEXT: Record<string, string> = {
  revolving_loan: '월 상환 회차가 없어 칸으로 나누지 않습니다.',
  loan_dates_not_recorded: '시작일이나 만기일 기록이 없어 칸으로 나누지 않습니다.',
  loan_dates_not_usable: '기록된 시작일과 만기일로는 기간을 나눌 수 없습니다.',
  count_not_recorded: '총 횟수 기록이 없어 칸으로 나누지 않습니다.',
  start_not_recorded: '시작일 기록이 없어 칸으로 나누지 않습니다.',
  cycle_not_recorded: '주기 기록이 없어 칸으로 나누지 않습니다.',
}

function LoanCard({ item }: { item: CommitmentItem }) {
  const { open, toggle, id } = useDisclosure()
  const schedule = item.history?.schedule ?? null
  const drawable = schedule && schedule.slots.length > 0
  const balance = item.loan_balance == null ? null : { value: formatNetWon(item.loan_balance), note: item.loan_balance_as_of ? `${formatDateKo(item.loan_balance_as_of)} 잔액` : '기록된 잔액' }
  const maturity = item.end_date ? `${formatPeriodKo(item.end_date.slice(0, 7))} 만기` : '만기 기록 없음'
  const title = <Title item={item} sub={item.loan_kind === 'overdraft' ? '한도 대출' : <Meta parts={[repaymentText(item), maturity]} />} open={open} onToggle={toggle} controls={id} />
  const details = open ? <CommitmentDetails item={item} id={id} /> : null
  if (!drawable) {
    const amount = item.monthly_burden != null ? { value: burdenText(item), note: '월 상환액' } : balance
    return (
      <Panel>
        <div onClick={rowClick(toggle)} className="flex cursor-pointer flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 hover:bg-bg-hover md:px-5">
          {title}
          <p className="order-3 basis-full text-caption text-muted-foreground md:order-none md:flex-1 md:basis-auto">{UNAVAILABLE_TEXT[schedule?.unavailable_reason ?? ''] ?? '기간 기록이 없어 칸으로 나누지 않습니다.'}</p>
          {amount ? <div className="ml-auto text-right"><p className="tnum text-title font-medium md:text-kpi">{amount.value}</p><p className="text-caption text-muted-foreground">{amount.note}</p></div>
            : <p className="ml-auto text-caption text-muted-foreground">월 상환액 기록 없음</p>}
        </div>
        {details}
      </Panel>
    )
  }
  const facts: Array<[string, string]> = [['남은 기간', `${schedule.remaining_count}개월`]]
  if (schedule.counts_by_state.not_linked) facts.push(['연결된 거래 없음', `${schedule.counts_by_state.not_linked}개월`])
  // 월 상환액 기록이 없으면 잔액을 앞세운다.
  const lead = item.monthly_burden != null || !balance ? { value: burdenText(item), note: '월 상환액' } : balance
  if (lead !== balance && balance) facts.push([balance.note, balance.value])
  if (lead === balance) facts.push(['월 상환액', '기록 없음'])
  return (
    <Panel>
      <div onClick={rowClick(toggle)} className="grid cursor-pointer gap-5 p-4 md:p-5 xl:grid-cols-[230px_minmax(0,1fr)] xl:gap-x-9">
        <div className="grid content-start gap-4 md:grid-cols-[auto_1fr] md:gap-x-8 md:gap-y-3 xl:grid-cols-1 xl:gap-y-4">
          {title}
          <div className="md:text-right xl:text-left"><p className="tnum text-kpi font-medium">{lead.value}</p><p className="text-caption text-muted-foreground">{lead.note}</p></div>
          <dl className="tnum grid gap-x-8 gap-y-1 text-caption md:col-span-2 md:grid-cols-2 xl:col-span-1 xl:grid-cols-1">
            {facts.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </div>
        <LoanGrid item={item} schedule={schedule} />
      </div>
      {details}
    </Panel>
  )
}

export function LoanList({ items }: { items: CommitmentItem[] }) {
  return <ul aria-label="대출" className="grid gap-3.5">{items.map((item) => <li key={item.commitment_key} className="min-w-0"><LoanCard item={item} /></li>)}</ul>
}

export function LoanLegend({ items }: { items: CommitmentItem[] }) {
  const shown = SLOT_ORDER.filter((state) => items.some((item) => item.history?.schedule?.counts_by_state[state]))
  if (shown.length === 0) return null
  return <Legend items={shown.map((state) => ({ tone: SLOT_TONE[state], label: slotText(state, 'month') }))} />
}

const HEAD = 'hidden border-b border-ui-border bg-bg-side px-[18px] py-2 text-caption text-muted-foreground md:grid'
const ROW = 'grid items-center gap-x-4 gap-y-2.5 px-4 py-3.5 md:px-[18px] md:py-3 xl:gap-x-6'
const FIXED_GRID = 'md:grid-cols-[minmax(130px,1fr)_minmax(170px,1.5fr)_82px_96px] xl:grid-cols-[minmax(150px,1.1fr)_minmax(200px,2fr)_104px_116px_112px]'
const OPEN_GRID = 'md:grid-cols-[minmax(130px,1fr)_minmax(170px,1.5fr)_118px_96px] xl:grid-cols-[minmax(160px,1.1fr)_minmax(200px,1.6fr)_124px_96px_116px]'

/** 회차 하나가 칸 하나. 이어지지 않은 회차는 글로도 적는다. */
export function Ticks({ item, schedule }: { item: CommitmentItem; schedule: CommitmentSchedule }) {
  const counted = schedule.basis === 'recorded_count'
  const unit = counted ? 'count' : 'turn'
  const missing = schedule.slots.filter((slot) => slot.state === 'not_linked').map((slot) => slot.number)
  const label = `${item.name} ${schedule.total_count}회 중 ${schedule.elapsed_count}회 ${counted ? '기록됨' : '지남'}${missing.length ? `, ${missing.join('·')}회차 연결된 거래 없음` : ''}`
  const many = schedule.slots.length > 12
  return (
    <CellTips>
      <div role="img" aria-label={label} className={cn('flex', schedule.slots.length > 48 ? 'gap-px' : many ? 'gap-0.5' : 'gap-[3px]')}>
        {schedule.slots.map((slot) => <i key={slot.number} data-state={slot.state}
          data-tip={`${slot.number}회차${slot.period ? `, ${formatPeriodKo(slot.period)}` : ''}, ${slotText(slot.state, unit)}`}
          className={cn('h-4 min-w-0 flex-1', many ? 'rounded-[2px]' : 'rounded-[3px]', CELL_CLASS[SLOT_TONE[slot.state]])} />)}
      </div>
      {missing.length ? <p className="tnum pt-1 text-caption text-warn">! {missing.length > 4 ? `${missing.length}개 회차` : `${missing.join('·')}회차`} 연결된 거래 없음</p> : null}
    </CellTips>
  )
}

function FixedRow({ item }: { item: CommitmentItem }) {
  const { open, toggle, id } = useDisclosure()
  const schedule = item.history?.schedule ?? null
  const counted = schedule?.basis === 'recorded_count'
  const group = item.cycle === 'n_times' ? '횟수 약정' : KIND_TEXT[item.kind]
  const end = item.end_date ? formatPeriodKo(item.end_date.slice(0, 7)) : item.cycle === 'n_times' && item.total_count ? `총 ${item.total_count}회` : '기록 없음'
  const amount = item.monthly_burden != null
    ? { value: burdenText(item), note: null }
    : item.last_observed_amount != null ? { value: formatNetWon(item.last_observed_amount), note: '마지막 기록' } : { value: '기록 없음', note: null }
  return (
    <li className="border-t border-ui-border first:border-t-0">
      <div onClick={rowClick(toggle)} className={cn(ROW, 'cursor-pointer grid-cols-[minmax(0,1fr)_auto] hover:bg-bg-hover', FIXED_GRID)}>
        <Title item={item} open={open} onToggle={toggle} controls={id} sub={<>{group}<span className="xl:hidden"><Gap />{end}{item.end_date ? '까지' : ''}</span></>} />
        <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-auto">
          {schedule && schedule.slots.length > 0 ? <Ticks item={item} schedule={schedule} /> : <p className="text-caption text-muted-foreground">{UNAVAILABLE_TEXT[schedule?.unavailable_reason ?? ''] ?? '회차 기록이 없어 칸으로 나누지 않습니다.'}</p>}
        </div>
        <div className="tnum col-span-2 flex gap-1.5 text-caption md:col-span-1 md:block md:text-label">
          {schedule?.total_count != null ? <><p>{schedule.elapsed_count} / {schedule.total_count}회</p><p className="text-caption text-muted-foreground">{schedule.remaining_count}회 남음{counted ? ' (기록 기준)' : ''}</p></> : <p className="text-muted-foreground">회차 기록 없음</p>}
        </div>
        <p className="tnum hidden text-label xl:block">{end}</p>
        <div className="col-start-2 row-start-1 text-right md:col-start-auto md:row-start-auto"><p className="tnum text-body font-semibold">{amount.value}</p>{amount.note ? <p className="text-caption text-muted-foreground">{amount.note}</p> : null}</div>
      </div>
      {open ? <CommitmentDetails item={item} id={id} /> : null}
    </li>
  )
}

export function FixedList({ items }: { items: CommitmentItem[] }) {
  return (
    <Panel>
      <div aria-hidden="true" className={cn(HEAD, 'gap-x-4 xl:gap-x-6', FIXED_GRID)}><span>항목</span><span>진행</span><span>회차</span><span className="hidden xl:block">끝나는 때</span><span className="text-right">월 금액</span></div>
      <ul aria-label="끝이 있는 약정">{items.map((item) => <FixedRow key={item.commitment_key} item={item} />)}</ul>
    </Panel>
  )
}

function MonthStrip({ item, months, firstPeriod }: { item: CommitmentItem; months: string[]; firstPeriod: string | null }) {
  const recorded = new Map((item.history?.months ?? []).map((month) => [month.period, month]))
  const cells = months.map((period): { period: string; tone: CellTone; text: string } => {
    const month = recorded.get(period)
    if (month && month.transaction_count > 0) return { period, tone: 'on', text: `${formatNetWon(month.amount)}, ${month.transaction_count}건` }
    if (period === item.observation.period && item.observation.state === 'expected_not_observed') return { period, tone: 'missing', text: '주기상 있어야 하는데 기록 없음' }
    if (firstPeriod && period < firstPeriod) return { period, tone: 'empty', text: '거래 기록 시작 전' }
    return { period, tone: 'empty', text: '기록 없음' }
  })
  return (
    <CellStrip label={`${item.name} 최근 12개월 중 ${cells.filter((cell) => cell.tone === 'on').length}개월 기록 있음`}
      cells={cells.map((cell) => ({ key: cell.period, tone: cell.tone, text: `${formatPeriodKo(cell.period)}, ${cell.text}` }))} />
  )
}

function OpenRow({ item, months, firstPeriod }: { item: CommitmentItem; months: string[]; firstPeriod: string | null }) {
  const { open, toggle, id } = useDisclosure()
  const inherited = inheritedAdjustability(item)
  const amount = item.monthly_burden ?? item.last_observed_amount
  const note = item.monthly_burden != null || item.cycle === 'yearly' || amount == null
    ? (item.cycle ? item.cycle_label : '주기 기록 없음')
    : '마지막 기록'
  const category = item.category_minor || item.category_major || KIND_TEXT[item.kind]
  return (
    <li className="border-t border-ui-border first:border-t-0">
      <div onClick={rowClick(toggle)} className={cn(ROW, 'cursor-pointer grid-cols-[minmax(0,1fr)_auto] hover:bg-bg-hover', OPEN_GRID)}>
        <Title item={item} open={open} onToggle={toggle} controls={id} sub={<>{category}<span className="xl:hidden"><Gap />{item.adjustability_label}</span></>} />
        <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-auto"><MonthStrip item={item} months={months} firstPeriod={firstPeriod} /></div>
        <div className="col-span-2 md:col-span-1"><ObservationBadge item={item} short /></div>
        <div className="hidden text-label text-muted-foreground xl:block">{item.adjustability_label}{inherited ? <p className="text-micro">{inherited}</p> : null}</div>
        <div className="col-start-2 row-start-1 text-right md:col-start-auto md:row-start-auto"><p className="tnum text-body font-semibold">{amount == null ? '기록 없음' : formatNetWon(amount)}</p><p className="text-caption text-muted-foreground">{note}</p></div>
      </div>
      {open ? <CommitmentDetails item={item} id={id} /> : null}
    </li>
  )
}

export function OpenList({ items, period, firstPeriod }: { items: CommitmentItem[]; period: string; firstPeriod: string | null }) {
  const months = lastMonths(period, 12)
  return (
    <Panel>
      <div aria-hidden="true" className={cn(HEAD, 'items-center gap-x-4 xl:gap-x-6', OPEN_GRID)}>
        <span>항목</span>
        <span className="tnum grid grid-cols-12 gap-[3px] text-center text-micro">{months.map((month) => <span key={month} className="flex justify-center whitespace-nowrap">{Number(month.slice(5))}</span>)}</span>
        <span>{Number(period.slice(5))}월</span><span className="hidden xl:block">조정</span><span className="text-right">금액</span>
      </div>
      <ul aria-label="계속되는 약정">{items.map((item) => <OpenRow key={item.commitment_key} item={item} months={months} firstPeriod={firstPeriod} />)}</ul>
    </Panel>
  )
}
