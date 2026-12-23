import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronDown, Plus } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { categoryIcon } from '../../ds/categoryIcon'
import { ConfirmDanger } from '../../ds/ConfirmDanger'
import { MonthBars } from '../../ds/charts/MonthBars'
import { Field, TextInput } from '../../ds/Field'
import { Gap, IconCircle, Notice, Panel } from '../../ds/layout'
import { rowClick } from '../../ds/rowClick'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import { ListSkeleton, RowsSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { useDataStatus } from '../../hooks/useMetrics'
import { useOneOffEvent, useOneOffEventActions, useOneOffEvents } from '../../hooks/useOneOffEvents'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import { PageHeader } from '../../shell/PageHeader'
import type { OneOffEventDetail, OneOffEventInput, OneOffEvent } from '../../types/oneOffEvents'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { INACTIVE_REASON, MEMBER_STATUS, eventMonths } from './oneOffLabels'

/** 주소로 고른 묶음이 없을 때 처음부터 펼쳐 두는 수 */
const OPEN_FIRST = 3

function EventForm({ event, disabled, onSave, onCancel }: {
  event?: OneOffEventDetail
  disabled: boolean
  onSave: (input: OneOffEventInput) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(event?.name ?? '')
  const [note, setNote] = useState(event?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const dirty = event == null || name.trim() !== event.name || note !== (event.note ?? '')

  async function submit(form: FormEvent<HTMLFormElement>) {
    form.preventDefault()
    if (!dirty || !name.trim() || disabled) return
    try {
      setError(null)
      await onSave({ name: name.trim(), note: note || null })
    } catch (failure) {
      setError(writeErrorMessage(failure))
    }
  }

  return (
    <form className="grid gap-3" aria-label={event ? `${event.name} 이름·메모 고치기` : '새 일회성 묶음'} onSubmit={(form) => void submit(form)}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="묶음 이름"><TextInput value={name} onChange={(change) => setName(change.target.value)} required maxLength={100} disabled={disabled} /></Field>
        <Field label="메모 (선택)"><TextInput value={note} onChange={(change) => setNote(change.target.value)} disabled={disabled} /></Field>
      </div>
      {error ? <p role="alert" className="text-caption text-warn">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>취소</Button>
        <Button type="submit" disabled={disabled || !dirty || !name.trim()}>{event ? '묶음 정보 저장' : '묶음 만들기'}</Button>
      </div>
    </form>
  )
}

function EventBody({ event, endPeriod, hasWrite, onDeleted }: {
  event: OneOffEventDetail
  endPeriod: string | null
  hasWrite: boolean
  onDeleted: () => void
}) {
  const { update, remove, editMembers } = useOneOffEventActions()
  const busy = update.isPending || remove.isPending || editMembers.isPending
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const amounts = new Map(event.periods.map(({ period, amount }) => [period, amount]))
  const refunded = event.periods.filter(({ amount }) => amount < 0)

  async function discard() {
    try {
      await remove.mutateAsync(event.id)
      toast.success('일회성 묶음을 삭제했습니다')
      setConfirmDelete(false)
      onDeleted()
    } catch (error) {
      toast.error('묶음 삭제 실패', { description: writeErrorMessage(error) })
    }
  }

  async function detach(transactionId: number) {
    try {
      await editMembers.mutateAsync({ eventId: event.id, method: 'DELETE', transactionIds: [transactionId] })
      toast.success('묶음에서 거래를 뺐습니다')
    } catch (error) {
      toast.error('소속 해제 실패', { description: writeErrorMessage(error) })
    }
  }

  return (
    <>
      <div className="grid gap-2 px-4 pb-4 md:px-[18px]">
        {event.note ? <p className="text-label text-muted-foreground">{event.note}</p> : null}
        {event.periods.length ? (
          <MonthBars solid className="h-[84px]" name={`${event.name} 달별 금액`}
            points={eventMonths(event.periods.map(({ period }) => period), endPeriod).map((period) => ({ period, amount: amounts.get(period) ?? 0 }))} />
        ) : <p className="text-caption text-muted-foreground">귀속된 금액이 없습니다.</p>}
        {refunded.length ? <p className="tnum text-caption text-muted-foreground">돌려받은 돈이 더 많은 달<Gap />{refunded.map(({ period, amount }) => `${formatPeriodKo(period)} ${formatNetWon(amount)}`).join(', ')}</p> : null}
      </div>
      {event.members.length ? (
        <ul aria-label={`${event.name} 거래`}>
          {event.members.map((member) => (
            <li key={member.transaction_id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-t border-ui-border px-4 py-2.5 hover:bg-bg-hover md:grid-cols-[104px_minmax(0,1fr)_auto_auto] md:px-[18px]">
              <span className="tnum hidden text-caption text-muted-foreground md:block">{formatDateKo(member.date)}</span>
              <span className="min-w-0">
                <Link to={`/ledger?transaction_id=${member.transaction_id}`} className="break-words text-label hover:text-accent hover:underline">{member.merchant}</Link>
                <span className="block break-words text-caption text-muted-foreground">
                  <span className="md:hidden">{formatDateKo(member.date)}<Gap /></span>{[member.category_major, member.category_minor, member.description === member.merchant ? null : member.description].filter(Boolean).join(', ')}
                  {member.member_status === 'counted' ? null : `, ${MEMBER_STATUS[member.member_status]}${member.inactive_reason ? ` (${INACTIVE_REASON[member.inactive_reason]})` : ''}`}
                </span>
              </span>
              <span className="tnum whitespace-nowrap text-right text-label font-semibold">{member.currency === 'KRW' ? formatSignedWon(member.amount) : `${member.amount.toLocaleString('ko-KR')} ${member.currency}`}</span>
              <Button size="sm" variant="ghost" disabled={!hasWrite || busy} aria-label={`${member.merchant} 묶음에서 빼기`} onClick={() => void detach(member.transaction_id)}>빼기</Button>
            </li>
          ))}
        </ul>
      ) : <p className="border-t border-ui-border px-4 py-3 text-caption text-muted-foreground md:px-[18px]">직접 넣은 거래가 없습니다. 거래 원장에서 거래를 골라 이 묶음에 넣습니다.</p>}
      <div className="flex flex-wrap items-center gap-2 border-t border-ui-border px-4 py-3 md:px-[18px]">
        <Button asChild size="sm" variant="outline"><Link to="/ledger">거래 더 넣기</Link></Button>
        <Button size="sm" variant="outline" disabled={!hasWrite || busy} aria-expanded={editing} onClick={() => setEditing((open) => !open)}>이름·메모</Button>
        <Button size="sm" variant="outline" disabled={!hasWrite || busy} onClick={() => setConfirmDelete(true)}>묶음 삭제</Button>
        <Link to={`/ledger?one_off_event_id=${event.id}`} className="ml-auto text-label text-accent hover:underline">거래 원장에서 보기</Link>
      </div>
      {editing ? (
        <div className="border-t border-ui-border bg-bg-side px-4 py-3 md:px-[18px]">
          <EventForm event={event} disabled={busy || !hasWrite} onCancel={() => setEditing(false)} onSave={async (input) => {
            await update.mutateAsync({ eventId: event.id, input })
            toast.success('일회성 묶음을 저장했습니다')
            setEditing(false)
          }} />
        </div>
      ) : null}
      <ConfirmDanger
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="일회성 묶음 삭제"
        description={`'${event.name}' 묶음과 소속 연결을 삭제합니다. 거래 기록은 그대로 남고, 다시 평소 지출로 셉니다.`}
        confirmPhrase="삭제"
        confirmLabel="묶음 삭제"
        pending={remove.isPending}
        onConfirm={() => void discard()}
      />
    </>
  )
}

function EventPanel({ event, open, onToggle, endPeriod, hasWrite, onDeleted }: {
  event: OneOffEvent
  open: boolean
  onToggle: () => void
  endPeriod: string | null
  hasWrite: boolean
  onDeleted: () => void
}) {
  const detail = useOneOffEvent(open ? event.id : null)
  const first = detail.data?.members[0]
  return (
    <li><Panel>
      <div onClick={rowClick(onToggle)} className="flex cursor-pointer items-center justify-between gap-3 px-4 py-4 md:px-[18px]">
        <div className="flex min-w-0 items-center gap-3">
          <IconCircle icon={categoryIcon(first?.category_minor || first?.category_major)} />
          <div className="min-w-0">
            <h3 className="text-section">
              <button type="button" aria-expanded={open} onClick={onToggle} className="inline-flex items-center gap-1 break-words text-left hover:underline">
                {event.name}<ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-fast', open && 'rotate-180')} />
              </button>
            </h3>
            <p className="tnum text-caption text-muted-foreground">거래 {event.direct_member_count}건{event.first_date ? `, ${formatDateKo(event.first_date)}${event.last_date && event.last_date !== event.first_date ? ` ~ ${formatDateKo(event.last_date)}` : ''}` : ''}</p>
          </div>
        </div>
        <span className="tnum shrink-0 whitespace-nowrap text-title font-medium md:text-kpi"><span className="sr-only">일회성 합계 </span>{formatNetWon(event.counted_total)}</span>
      </div>
      {!open ? null : detail.isLoading ? <div className="p-4" style={{ minHeight: 156 + 67 * event.direct_member_count }}><ListSkeleton rows={event.direct_member_count + 2} /></div> : detail.error || !detail.data ? (
        <ErrorState message={loadErrorMessage(detail.error)} onRetry={() => void detail.refetch()} />
      ) : <EventBody event={detail.data} endPeriod={endPeriod} hasWrite={hasWrite} onDeleted={onDeleted} />}
    </Panel></li>
  )
}

export function OneOffEventsPage() {
  const hasWrite = useWriteAccess()
  const [params, setParams] = useSearchParams()
  const list = useOneOffEvents()
  const { create } = useOneOffEventActions()
  const status = useDataStatus()
  const endPeriod = status.data?.in_progress_period ?? status.data?.as_of.last_closed_period ?? null
  const [creating, setCreating] = useState(false)
  const [toggled, setToggled] = useState<Record<number, boolean>>({})
  const requestedId = Number(params.get('event'))
  const events = list.data ?? []
  const requested = events.some((event) => event.id === requestedId) ? requestedId : null
  const sorted = requested == null ? events : [...events].sort((a, b) => Number(b.id === requested) - Number(a.id === requested))

  return (
    <>
      <PageHeader title="일회성 지출" help="평소 지출과 나눠 보고 싶은 것을 묶습니다. 홈과 지출 분석에서 빼고 볼 수 있습니다. 환불을 어느 구매에 돌릴지 정했다면, 돌려받은 돈은 원래 구매가 든 묶음에서 돌려받은 달에 뺍니다."
        controls={creating ? null : <Button disabled={!hasWrite} onClick={() => setCreating(true)}><Plus aria-hidden="true" className="size-4" />새 묶음</Button>} />
      <div className="grid gap-3.5 [&>*]:min-w-0">
        {!hasWrite ? <Notice><Badge variant="warn">읽기 전용</Badge> API 키가 없어 묶음을 바꿀 수 없습니다.</Notice> : null}
        {creating ? (
          <Panel className="p-4 md:p-5">
            <EventForm disabled={create.isPending || !hasWrite} onCancel={() => setCreating(false)} onSave={async (input) => {
              const event = await create.mutateAsync(input)
              setParams({ event: String(event.id) })
              setCreating(false)
              toast.success('일회성 묶음을 만들었습니다')
            }} />
          </Panel>
        ) : null}
        {list.isLoading ? <RowsSkeleton rows={4} height={69} /> : list.error ? (
          <ErrorState message={loadErrorMessage(list.error)} onRetry={() => void list.refetch()} />
        ) : sorted.length === 0 ? <Panel className="p-5"><EmptyState message="등록된 일회성 묶음이 없습니다. 위의 새 묶음으로 만듭니다." /></Panel> : (
          <ul aria-label="일회성 묶음" className="grid gap-3.5 [&>*]:min-w-0">
            {sorted.map((event, index) => {
              const open = toggled[event.id] ?? (requested == null ? index < OPEN_FIRST : event.id === requested)
              return <EventPanel key={event.id} event={event} open={open} endPeriod={endPeriod} hasWrite={hasWrite}
                onToggle={() => setToggled((current) => ({ ...current, [event.id]: !open }))} onDeleted={() => setParams({})} />
            })}
          </ul>
        )}
      </div>
    </>
  )
}
