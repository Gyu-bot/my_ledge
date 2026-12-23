import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CreditCard, Plus } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Field, Select, TextInput } from '../../ds/Field'
import { formatNetWon, formatWon } from '../../ds/format'
import { Gap, IconCircle, Panel, Section } from '../../ds/layout'
import { RowsSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { useCommitments, useReadDataStatus } from '../../hooks/useMetrics'
import { useCreateInstallmentPlan, useInstallmentPlans, usePatchInstallmentPlan } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import type { CommitmentItem } from '../../types/readSurface'
import type { InstallmentPlanResponse, InstallmentPlanStatus } from '../../types/transaction'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { Ticks } from '../commitments/CommitmentSections'
import { OBSERVATION_TEXT } from '../commitments/commitmentText'

const STATUS_TEXT: Record<InstallmentPlanStatus, string> = { active: '진행 중', completed: '완료', cancelled: '중단' }
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3 md:grid-cols-[minmax(150px,1fr)_minmax(150px,1.4fr)_minmax(96px,auto)_auto] md:px-[18px]'

function today() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

function NewPlanForm({ merchant, amount, onDone }: { merchant: string; amount: string; onDone: () => void }) {
  const hasWrite = useWriteAccess()
  const create = useCreateInstallmentPlan()
  const [draft, setDraft] = useState({ display_name: '', merchant, payment_method: '', total_installments: '3', monthly_amount: amount, first_payment_date: today(), memo: '' })
  const total = Number(draft.total_installments)
  const monthly = Number(draft.monthly_amount)
  const valid = Boolean(draft.display_name.trim() && draft.merchant.trim() && draft.first_payment_date && Number.isInteger(total) && total >= 1 && Number.isInteger(monthly) && monthly >= 1)
  const field = (key: keyof typeof draft) => ({ disabled: !hasWrite || create.isPending, value: draft[key], onChange: (event: { target: { value: string } }) => setDraft((current) => ({ ...current, [key]: event.target.value })) })

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!valid) return
    try {
      const created = await create.mutateAsync({ display_name: draft.display_name.trim(), merchant: draft.merchant.trim(), payment_method: draft.payment_method.trim() || null, total_installments: total, monthly_amount: monthly, first_payment_date: draft.first_payment_date, memo: draft.memo.trim() || null })
      toast.success(`${created.display_name} 계획을 만들었습니다`, { description: '확인할 거래에서 맞는 회차를 연결하세요' })
      onDone()
    } catch (error) { toast.error('할부 계획을 만들지 못했습니다', { description: writeErrorMessage(error) }) }
  }

  return (
    <Panel className="p-4 md:p-5">
      <form aria-label="할부 계획 만들기" onSubmit={(event) => void save(event)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 [&_input]:min-w-0">
        <Field label="할부 이름"><TextInput {...field('display_name')} /></Field>
        <Field label="거래처"><TextInput {...field('merchant')} /></Field>
        <Field label="결제수단"><TextInput {...field('payment_method')} /></Field>
        <Field label="총 횟수"><TextInput type="number" min={1} {...field('total_installments')} /></Field>
        <Field label="한 달 금액"><TextInput type="number" min={1} {...field('monthly_amount')} /></Field>
        <Field label="첫 결제일"><TextInput type="date" {...field('first_payment_date')} /></Field>
        <Field label="메모" className="sm:col-span-2 lg:col-span-3"><TextInput {...field('memo')} /></Field>
        <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3"><Button variant="ghost" onClick={onDone}>취소</Button><Button type="submit" disabled={!hasWrite || !valid || create.isPending}>계획 저장</Button></div>
      </form>
    </Panel>
  )
}

/** 고른 달에 이 할부가 어땠는지. 미납 판정이 아니라 연결된 기록만 말한다. */
function monthState(item: CommitmentItem): { label: string; warn: boolean; over: boolean } {
  const { observation, start_date: start, end_date: end } = item
  const cancelled = item.lifecycle_detail === 'cancelled'
  const over = item.lifecycle === 'ended' || (end != null && observation.period > end.slice(0, 7))
  const before = observation.period !== '' && start != null && observation.period < start.slice(0, 7)
  const status = cancelled ? '중단' : over ? '종료' : before ? '시작 전' : null
  const label = observation.state === 'not_expected' ? '예정 없음' : OBSERVATION_TEXT[observation.state]
  return { label: status ? `${status}, ${label}` : label, warn: observation.state === 'expected_not_observed' || observation.state === 'unlinked_transaction_present', over }
}

function MonthRecord({ item }: { item: CommitmentItem }) {
  const { observation, start_date: start, end_date: end } = item
  const dates = `첫 결제일 ${start ? formatDateKo(start) : '기록 없음'}, 마지막 회차 예정일 ${end ? formatDateKo(end) : '기록 없음'}`
  const none = observation.state === 'not_expected'
  return (
    <div className="tnum grid gap-0.5 text-caption text-muted-foreground">
      <p>{dates}</p>
      {none || monthState(item).over ? null : <p>한 달 금액 {item.monthly_burden == null ? '기록 없음' : formatWon(item.monthly_burden)}<Gap />남은 회차 {item.remaining_count == null ? '기록 없음' : `${item.remaining_count}회`}</p>}
      {observation.observed_transaction_count > 0 ? <p>{formatPeriodKo(observation.period)}에 연결된 결제 {formatNetWon(observation.observed_amount)}<Gap />{observation.reason_label}</p>
        : observation.state === 'observed' ? <p>이 달 회차에 다른 달의 거래가 연결되어 있습니다.</p>
          : none ? null : <p>{observation.reason_label}</p>}
    </div>
  )
}

function PlanRow({ plan, item }: { plan: InstallmentPlanResponse; item: CommitmentItem | undefined }) {
  const hasWrite = useWriteAccess()
  const patch = usePatchInstallmentPlan()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(plan.display_name)
  const [memo, setMemo] = useState(plan.memo ?? '')
  const [status, setStatus] = useState(plan.status)
  const schedule = item?.history?.schedule ?? null
  const state = item ? monthState(item) : null

  async function save() {
    if (!name.trim()) return
    try {
      await patch.mutateAsync({ id: plan.id, data: { display_name: name.trim(), memo: memo.trim() || null, ...(status !== plan.status ? { status } : {}) } })
      toast.success(`${name.trim()} 계획을 저장했습니다`)
    } catch (error) { toast.error('저장하지 못했습니다', { description: writeErrorMessage(error) }) }
  }

  return (
    <li className="border-t border-ui-border first:border-t-0">
      <div className={cn(ROW, 'hover:bg-bg-hover')}>
        <div className="flex min-w-0 items-center gap-3">
          <IconCircle icon={CreditCard} />
          <div className="min-w-0">
            <h4 className="break-words text-label font-semibold">{plan.display_name}</h4>
            <div className="tnum flex flex-wrap items-center gap-1 text-caption text-muted-foreground">
              <span>{schedule?.total_count != null ? `${schedule.elapsed_count} / ${schedule.total_count}회` : `총 ${plan.total_installments}회`}</span>
              {plan.status !== 'active' && !state ? <Badge>{STATUS_TEXT[plan.status]}</Badge> : null}
              {state ? <Badge variant={state.warn ? 'warn' : 'neutral'}>{state.label}</Badge> : null}
            </div>
          </div>
        </div>
        <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-auto">
          {item && schedule?.slots.length ? <Ticks item={item} schedule={schedule} /> : <p className="text-caption text-muted-foreground">회차 기록 없음</p>}
        </div>
        <p className="tnum text-right text-label font-semibold">{formatWon(plan.monthly_amount)}</p>
        <Button size="sm" variant="outline" className="col-start-2 row-start-3 justify-self-end md:col-start-auto md:row-start-auto" aria-expanded={open} aria-label={`${plan.display_name} 고치기`} onClick={() => setOpen(!open)}>고치기</Button>
      </div>
      {open ? (
        <div className="grid gap-4 border-t border-ui-border bg-bg-side px-4 py-4 md:px-[18px]">
          <div className="grid gap-1">
            <p className="text-label">{[plan.merchant, plan.payment_method ?? '결제수단 기록 없음', `총 ${plan.total_installments}회`].join(', ')}</p>
            {item ? <MonthRecord item={item} /> : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-3 [&_input]:min-w-0">
            <Field label="이름"><TextInput disabled={!hasWrite} value={name} onChange={(event) => setName(event.target.value)} /></Field>
            <Field label="진행 상태" hint="완료·중단하면 앞으로 낼 금액에서 뺍니다"><Select aria-label={`${plan.display_name} 진행 상태`} disabled={!hasWrite} value={status} onChange={(event) => setStatus(event.target.value as InstallmentPlanStatus)}>{(Object.entries(STATUS_TEXT) as [InstallmentPlanStatus, string][]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
            <Field label="메모"><TextInput disabled={!hasWrite} value={memo} onChange={(event) => setMemo(event.target.value)} /></Field>
          </div>
          <Button className="justify-self-end" disabled={!hasWrite || patch.isPending || !name.trim()} onClick={() => void save()}>저장</Button>
        </div>
      ) : null}
    </li>
  )
}

export function InstallmentPlansSection() {
  const hasWrite = useWriteAccess()
  const [params, setParams] = useSearchParams()
  const requested = params.get('month')
  const period = requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : null
  const merchant = params.get('prefill_merchant') ?? ''
  const amount = params.get('prefill_amount') ?? ''
  const [creating, setCreating] = useState(Boolean(merchant || amount))
  const plans = useInstallmentPlans()
  const status = useReadDataStatus()
  const commitments = useCommitments(period)
  const records = new Map((commitments.data?.data.items ?? []).flatMap((item) => item.kind === 'installment' && item.source_id != null ? [[item.source_id, item] as const] : []))
  const items = plans.data?.items ?? []
  const active = items.filter((plan) => plan.status === 'active').length

  function setMonth(month: string) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (month) next.set('month', month)
      else next.delete('month')
      return next
    }, { replace: true })
  }

  return (
    <Section level={3} title="할부 계획" description={plans.data ? `진행 중 ${active}개, 전체 ${items.length}개. 한 칸이 한 회차입니다.` : '한 칸이 한 회차입니다.'}
      help="고른 달의 상태는 이 달에 연결된 기록이 있는지를 말합니다. 앞으로의 출금 예측이나 미납 판정이 아닙니다."
      action={<>
        <Select aria-label="할부 기록을 볼 달" value={period ?? commitments.data?.data.period ?? ''} onChange={(event) => setMonth(event.target.value)}>
          {[...(status.data?.data.periods ?? [])].reverse().map((item) => <option key={item.period} value={item.period}>{formatPeriodKo(item.period)}</option>)}
        </Select>
        {creating ? null : <Button variant="outline" disabled={!hasWrite} onClick={() => setCreating(true)}><Plus aria-hidden="true" className="size-4" />계획 만들기</Button>}
      </>}>
      {creating ? <NewPlanForm merchant={merchant} amount={amount} onDone={() => setCreating(false)} /> : null}
      {commitments.error ? <ErrorState message="회차 기록을 불러오지 못했습니다." onRetry={() => void commitments.refetch()} /> : null}
      {plans.isLoading ? <RowsSkeleton rows={4} height={92} /> : plans.error ? <ErrorState message={loadErrorMessage(plans.error)} onRetry={() => void plans.refetch()} />
        : items.length === 0 ? <Panel className="p-5"><EmptyState message="아직 만든 할부 계획이 없습니다." /></Panel>
          : <Panel><ul aria-label="할부 계획">{items.map((plan) => <PlanRow key={plan.id} plan={plan} item={records.get(plan.id)} />)}</ul></Panel>}
    </Section>
  )
}
