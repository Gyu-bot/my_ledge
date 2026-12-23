import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useState, type FormEvent } from 'react'
import { ChevronDown, ListChecks, Plus, Repeat, Tag } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { RecurringCommitmentMembersPanel } from './RecurringCommitmentMembers'
import { RecurringCleanupControls } from './RecurringCleanupControls'
import { RecurringRenamedCandidates } from './RecurringRenamedCandidates'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Input as TextInput } from '../../components/ui/input'
import { ConfirmDanger } from '../../ds/ConfirmDanger'
import { Field, Select } from '../../ds/Field'
import { categoryIcon } from '../../ds/categoryIcon'
import { formatNetWon } from '../../ds/format'
import { CellStrip, Chips, IconCircle, PageBody, Panel, Section, type ChipOption, type StripCell } from '../../ds/layout'
import { rowClick } from '../../ds/rowClick'
import { RowsSkeleton, Skeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import {
  useCreateRecurringCommitment,
  useDeleteRecurringCommitment,
  useEndRecurringCommitment,
  useRecurringCommitments,
  useRecurringRenamedCandidates,
  useUpdateRecurringCommitment,
} from '../../hooks/useNature'
import { useDataStatus, useSpendCube } from '../../hooks/useMetrics'
import { useTransactionFilterOptions } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import type {
  AdjustabilityValue,
  CommitmentAmountKind,
  CommitmentCycle,
  CommitmentScope,
  MerchantMatch,
  RecurringCommitment,
  RecurringCommitmentCreateRequest,
} from '../../types/nature'
import { formatDateKo, formatPeriodKo, lastMonths } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { merchantRuleError, recurringCommitmentName as bundleName } from '../classification/membership'
import {
  ADJUSTABILITY_HELP,
  ADJUSTABILITY_TEXT,
  AMOUNT_KIND_TEXT,
  CYCLE_TEXT,
  MERCHANT_MATCH_TEXT,
  ORIGIN_TEXT,
  SCOPE_TEXT,
  categoryText,
} from '../classification/labels'

interface FormState {
  label: string
  match_scope: CommitmentScope
  merchant_match: MerchantMatch
  merchant: string
  category_major: string
  category_minor: string
  cycle: '' | CommitmentCycle
  total_count: string
  amount_kind: '' | CommitmentAmountKind
  adjustability: '' | AdjustabilityValue
  start_date: string
  end_date: string
  memo: string
}

const EMPTY_FORM: FormState = {
  label: '',
  match_scope: 'merchant',
  merchant_match: 'exact',
  merchant: '',
  category_major: '',
  category_minor: '',
  cycle: '',
  total_count: '',
  amount_kind: '',
  adjustability: '',
  start_date: '',
  end_date: '',
  memo: '',
}

function formFrom(item: RecurringCommitment): FormState {
  return {
    label: item.label ?? '',
    match_scope: item.match_scope,
    merchant_match: item.merchant_match,
    merchant: item.merchant ?? '',
    category_major: item.category_major,
    category_minor: item.category_minor ?? '',
    cycle: item.cycle ?? '',
    total_count: item.total_count != null ? String(item.total_count) : '',
    amount_kind: item.amount_kind ?? '',
    adjustability: item.adjustability ?? '',
    start_date: item.start_date ?? '',
    end_date: item.end_date ?? '',
    memo: item.memo ?? '',
  }
}

function validate(form: FormState): string | null {
  if (!form.category_major.trim()) return '대분류를 고르세요.'
  if (form.match_scope === 'merchant') {
    const problem = merchantRuleError(form.merchant_match, form.merchant)
    if (problem) return problem
  }
  if (form.cycle === 'n_times') {
    const count = Number(form.total_count)
    if (!Number.isInteger(count) || count < 1) return '정해진 횟수 약정은 전체 횟수(1 이상)가 필요합니다.'
  }
  if (form.start_date && form.end_date && form.end_date < form.start_date) return '종료일이 시작일보다 앞설 수 없습니다.'
  return null
}

function requestFrom(form: FormState): RecurringCommitmentCreateRequest {
  return {
    label: form.label.trim() || null,
    match_scope: form.match_scope,
    merchant_match: form.match_scope === 'merchant' ? form.merchant_match : 'exact',
    merchant: form.match_scope === 'merchant' ? form.merchant.trim() : null,
    category_major: form.category_major.trim(),
    category_minor: form.category_minor.trim() || null,
    cycle: form.cycle || null,
    total_count: form.cycle === 'n_times' ? Number(form.total_count) : null,
    amount_kind: form.amount_kind || null,
    adjustability: form.adjustability || null,
    start_date: form.start_date || null,
    end_date: form.end_date || null,
    memo: form.memo.trim() || null,
  }
}

function CommitmentForm({
  initial,
  submitLabel,
  primary = false,
  pending,
  onSubmit,
  onCancel,
}: {
  initial: FormState
  submitLabel: string
  primary?: boolean
  pending: boolean
  onSubmit: (form: FormState) => void
  onCancel: () => void
}) {
  const hasWrite = useWriteAccess()
  const options = useTransactionFilterOptions()
  const [form, setForm] = useState<FormState>(initial)
  const [error, setError] = useState<string | null>(null)
  const majors = options.data?.category_options ?? []
  const minors = options.data?.category_minor_options_by_major[form.category_major] ?? []

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validate(form)
    setError(problem)
    if (!problem) onSubmit(form)
  }

  return (
    <form onSubmit={submit} aria-label={submitLabel} className="flex flex-col gap-3">
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 [&_input]:min-w-0 [&_select]:min-w-0 [&_select]:max-w-full">
        <Field label="이름 (선택)">
          <TextInput value={form.label} disabled={!hasWrite} onChange={(event) => set('label', event.target.value)} placeholder="비우면 거래처·카테고리로 표시" />
        </Field>
        <Field label="묶는 기준">
          <Select value={form.match_scope} disabled={!hasWrite} onChange={(event) => set('match_scope', event.target.value as CommitmentScope)}>
            <option value="merchant">{SCOPE_TEXT.merchant} (이 거래처의 이 카테고리 지출)</option>
            <option value="category">{SCOPE_TEXT.category} (이 카테고리의 모든 지출)</option>
          </Select>
        </Field>
        {form.match_scope === 'merchant' ? (
          <Field label={form.merchant_match === 'exact' ? '거래처 (분석용 거래처 이름 그대로)' : form.merchant_match === 'prefix' ? '거래처 이름의 시작 글자' : '거래처 이름에 포함할 글자'}>
            <TextInput value={form.merchant} disabled={!hasWrite} onChange={(event) => set('merchant', event.target.value)} />
          </Field>
        ) : null}
        {form.match_scope === 'merchant' ? <Field label="일치 방식" help={<InfoTooltip label="일치 방식" content="시작과 포함은 공백과 대소문자를 무시하고 2글자부터 비교합니다. 카테고리와 기간도 맞아야 합니다." />}>
          <Select value={form.merchant_match} onChange={(event) => set('merchant_match', event.target.value as MerchantMatch)} disabled={!hasWrite}>
            {Object.entries(MERCHANT_MATCH_TEXT).map(([mode, text]) => <option key={mode} value={mode}>{text}</option>)}
          </Select>
        </Field> : null}
        <Field label="대분류">
          <Select value={form.category_major} disabled={!hasWrite} onChange={(event) => setForm((current) => ({ ...current, category_major: event.target.value, category_minor: '' }))}>
            <option value="">고르세요</option>
            {!majors.includes(form.category_major) && form.category_major ? <option value={form.category_major}>{form.category_major}</option> : null}
            {majors.map((major) => <option key={major} value={major}>{major}</option>)}
          </Select>
        </Field>
        <Field label="소분류" help={<InfoTooltip label="소분류" content="소분류까지 같은 거래만 묶입니다. ‘없음’은 소분류가 없는 거래입니다." />}>
          <Select value={form.category_minor} disabled={!hasWrite} onChange={(event) => set('category_minor', event.target.value)}>
            <option value="">없음</option>
            {!minors.includes(form.category_minor) && form.category_minor ? <option value={form.category_minor}>{form.category_minor}</option> : null}
            {minors.map((minor) => <option key={minor} value={minor}>{minor}</option>)}
          </Select>
        </Field>
        <Field label="주기" help={<InfoTooltip label="주기" content="‘기록하지 않음’으로 저장하면 주기가 없는 것으로 확인합니다." />}>
          <Select value={form.cycle} disabled={!hasWrite} onChange={(event) => set('cycle', event.target.value as FormState['cycle'])}>
            <option value="">기록하지 않음</option>
            <option value="monthly">{CYCLE_TEXT.monthly}</option>
            <option value="yearly">{CYCLE_TEXT.yearly}</option>
            <option value="n_times">{CYCLE_TEXT.n_times}</option>
          </Select>
        </Field>
        {form.cycle === 'n_times' ? (
          <Field label="전체 횟수">
            <TextInput type="number" min={1} value={form.total_count} disabled={!hasWrite} onChange={(event) => set('total_count', event.target.value)} />
          </Field>
        ) : null}
        <Field label="금액">
          <Select value={form.amount_kind} disabled={!hasWrite} onChange={(event) => set('amount_kind', event.target.value as FormState['amount_kind'])}>
            <option value="">아직 정하지 않음</option>
            <option value="fixed">{AMOUNT_KIND_TEXT.fixed}</option>
            <option value="variable">{AMOUNT_KIND_TEXT.variable}</option>
          </Select>
        </Field>
        <Field label="조정 가능성">
          <Select value={form.adjustability} disabled={!hasWrite} onChange={(event) => set('adjustability', event.target.value as FormState['adjustability'])}>
            <option value="">{form.match_scope === 'merchant' ? '정하지 않음 (카테고리 묶음이나 기본값을 따름)' : '정하지 않음 (카테고리 기본값을 따름)'}</option>
            <option value="protected">보호 ({ADJUSTABILITY_HELP.protected})</option>
            <option value="adjustable">조정 가능 ({ADJUSTABILITY_HELP.adjustable})</option>
          </Select>
        </Field>
        <Field label="시작일 (선택)">
          <TextInput type="date" value={form.start_date} disabled={!hasWrite} onChange={(event) => set('start_date', event.target.value)} />
        </Field>
        <Field label="종료일 (선택)">
          <TextInput type="date" value={form.end_date} disabled={!hasWrite} onChange={(event) => set('end_date', event.target.value)} />
        </Field>
        <Field label="메모 (선택)" className="sm:col-span-2">
          <TextInput value={form.memo} disabled={!hasWrite} onChange={(event) => set('memo', event.target.value)} />
        </Field>
      </div>
      {error ? <p role="alert" className="text-caption text-warn">{error}</p> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>취소</Button>
        <Button type="submit" variant={primary ? 'default' : 'outline'} disabled={!hasWrite || pending}>{pending ? '저장 중…' : submitLabel}</Button>
      </div>
    </form>
  )
}

function isEnded(item: RecurringCommitment, today: string): boolean {
  return item.end_date != null && item.end_date < today
}

const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3 md:grid-cols-[minmax(170px,1.2fr)_minmax(150px,1.3fr)_104px_auto] md:px-[18px]'

function CommitmentRow({ item, months, amounts, amountsLoading, today, startEditing, editing, onDone, selected, onSelect }: {
  item: RecurringCommitment
  months: string[]
  /** 달 → 그 달에 묶음에 속한 순지출. 거래가 없던 달은 없다. 읽는 중이거나 읽지 못했으면 null */
  amounts: Map<string, { amount: number; count: number }> | null
  amountsLoading: boolean
  today: string
  startEditing: () => void
  editing: boolean
  onDone: () => void
  selected: boolean
  /** 골라서 합치거나 지우는 중일 때만 준다 */
  onSelect?: () => void
}) {
  const hasWrite = useWriteAccess()
  const update = useUpdateRecurringCommitment()
  const end = useEndRecurringCommitment()
  const remove = useDeleteRecurringCommitment()
  const [endDate, setEndDate] = useState('')
  const [ending, setEnding] = useState(false)
  const [showMembers, setShowMembers] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // 확인이 필요한 묶음은 바로 확인할 수 있게 펼쳐 둔다.
  const [opened, setOpened] = useState<boolean | null>(null)
  const open = opened ?? item.needs_attribute_confirmation
  const ended = isEnded(item, today)
  const icon = categoryIcon(item.category_minor || item.category_major)
  const lastPeriod = amounts ? [...amounts.keys()].sort().pop() : undefined
  const lastAmount = lastPeriod ? amounts?.get(lastPeriod)?.amount ?? null : null
  const cells = months.map((period): StripCell => {
    const month = amounts?.get(period)
    return { key: period, tone: month ? 'on' : 'empty', text: `${formatPeriodKo(period)}, ${month ? `${formatNetWon(month.amount)}, ${month.count}건` : '거래 없음'}` }
  })
  const strip = amounts && months.length
    ? <CellStrip cells={cells} label={`${bundleName(item)} 최근 12개월 중 ${cells.filter((cell) => cell.tone === 'on').length}개월 거래 있음`} />
    : amountsLoading ? <Skeleton className="h-4" />
      : <span className="text-caption text-muted-foreground">{months.length || !amounts ? '달별 기록을 읽지 못했습니다' : '가져온 거래 없음'}</span>
  const facts: Array<[string, string]> = [
    ['묶는 기준', item.match_scope === 'merchant' ? `${SCOPE_TEXT.merchant}, ${MERCHANT_MATCH_TEXT[item.merchant_match]}` : SCOPE_TEXT.category],
    ['주기', item.cycle ? `${CYCLE_TEXT[item.cycle]}${item.cycle === 'n_times' && item.total_count != null ? ` (${item.total_count}회)` : ''}` : item.attributes_confirmed_at ? '기록하지 않음 (확인함)' : '미정'],
    ['금액', item.amount_kind ? AMOUNT_KIND_TEXT[item.amount_kind] : '미정'],
    ['조정 가능성', item.adjustability ? ADJUSTABILITY_TEXT[item.adjustability] : '미정'],
    ['기간', `${item.start_date ? formatDateKo(item.start_date) : '처음부터'} ~ ${item.end_date ? formatDateKo(item.end_date) : '끝 없음'}`],
    ['기록된 거래', `${item.observed_transaction_count}회${item.first_observed_date ? ` (${item.first_observed_date} ~ ${item.last_observed_date})` : ''}`],
    ['등록', ORIGIN_TEXT[item.origin]],
    ...(item.memo ? [['메모', item.memo] as [string, string]] : []),
  ]

  async function save(form: FormState) {
    try {
      await update.mutateAsync({ id: item.id, data: requestFrom(form) })
      toast.success('정기 지급을 고쳤습니다', { description: bundleName(item) })
      onDone()
    } catch (error) {
      toast.error('저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function confirmAttributes() {
    try {
      await update.mutateAsync({ id: item.id, data: { confirm_attributes: true } })
      toast.success('주기와 금액을 확인했습니다', { description: bundleName(item) })
      onDone()
    } catch (error) {
      toast.error('확인 내용을 저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function finish() {
    if (!endDate) return
    try {
      await end.mutateAsync({ id: item.id, endDate })
      toast.success(`${formatDateKo(endDate)}까지로 끝냈습니다`, { description: '그 뒤의 거래는 규칙으로 들어오지 않으며, 직접 넣은 거래는 남습니다.' })
      setEnding(false)
    } catch (error) {
      toast.error('끝내지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function destroy() {
    try {
      await remove.mutateAsync(item.id)
      toast.success('정기 지급을 지웠습니다', { description: '속했던 거래는 수시 지출로 돌아갑니다.' })
      setConfirmDelete(false)
    } catch (error) {
      toast.error('지우지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  return (
    <li id={`recurring-${item.id}`} className="border-t border-ui-border first:border-t-0">
      <div onClick={rowClick(() => setOpened(!open))} className={cn(ROW, 'cursor-pointer hover:bg-bg-hover')}>
        <div className="flex min-w-0 items-center gap-3">
          {onSelect ? <Checkbox aria-label={`${bundleName(item)} 선택`} checked={selected} onCheckedChange={onSelect} disabled={!hasWrite} /> : null}
          <IconCircle icon={icon === Tag ? Repeat : icon} />
          <div className="min-w-0">
            <h4 className="text-label font-semibold">
              <button type="button" aria-expanded={open} aria-label={`${bundleName(item)} 자세히`} onClick={() => setOpened(!open)} className="flex max-w-full items-center gap-1 rounded-sm text-left hover:underline">
                <span className="min-w-0 break-words">{bundleName(item)}</span>
                <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform duration-fast', open && 'rotate-180')} />
              </button>
            </h4>
            <p className="text-caption text-muted-foreground">{categoryText(item.category_major, item.category_minor)}</p>
            {item.low_observation || item.needs_attribute_confirmation || ended ? <div className="mt-1 flex flex-wrap gap-1">
              {item.needs_attribute_confirmation ? <Badge variant="warn">! 확인 필요</Badge> : null}
              {item.low_observation ? <Badge variant="warn">! 기록 1회뿐</Badge> : null}
              {ended ? <Badge variant="neutral">끝남</Badge> : null}
            </div> : null}
          </div>
        </div>
        <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-auto">{strip}</div>
        <div className="col-start-2 row-start-1 text-right md:col-start-auto md:row-start-auto">
          {!amounts ? (amountsLoading ? <Skeleton className="ml-auto h-4 w-16" /> : null) : <p className="tnum text-label font-semibold">{lastAmount == null ? '12개월간 없음' : formatNetWon(lastAmount)}</p>}
          <p className="text-caption text-muted-foreground">{item.cycle ? `${CYCLE_TEXT[item.cycle]}${item.cycle === 'n_times' && item.total_count != null ? ` ${item.total_count}회` : ''}` : item.attributes_confirmed_at ? '주기 없음 (확인함)' : '주기 미정'}</p>
        </div>
        <Button className="col-span-2 justify-self-end md:col-span-1" size="sm" variant="outline" disabled={!hasWrite} onClick={startEditing}>고치기</Button>
      </div>
      {open ? <div className="grid gap-3 border-t border-ui-border bg-bg-side px-4 py-3 md:px-[18px]">
        <dl className="tnum grid gap-x-8 gap-y-1 text-caption sm:grid-cols-2">
          {facts.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="text-right">{value}</dd></div>)}
        </dl>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" aria-expanded={showMembers} onClick={() => setShowMembers(!showMembers)}>소속 거래 {item.member_transaction_count}건</Button>
          <Button size="sm" variant="outline" disabled={!hasWrite} aria-expanded={ending} onClick={() => setEnding((value) => !value)}>끝내기</Button>
          <Button size="sm" variant="ghost" className="text-expense hover:bg-expense-bg hover:text-expense" disabled={!hasWrite} onClick={() => setConfirmDelete(true)}>지우기</Button>
        </div>
      {showMembers ? <RecurringCommitmentMembersPanel id={item.id} hasWrite={hasWrite} /> : null}
      {item.needs_attribute_confirmation ? (
        <div className="flex flex-wrap items-center gap-2 text-caption text-text-secondary">
          <span>이전 분류의 주기·금액 확인</span>
          <InfoTooltip label="주기·금액 확인" content="빈 주기는 그대로 둘 수 있습니다. 바꾸려면 고치기를 누르세요." />
          <Button size="sm" variant="outline" disabled={!hasWrite || update.isPending} onClick={() => void confirmAttributes()}>지금 주기·금액 그대로 확인</Button>
        </div>
      ) : null}
      {ending ? (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="마지막 날" help={<InfoTooltip label="마지막 날" content="이 날 뒤의 거래는 묶음에 들어오지 않습니다. 직접 넣은 거래는 남습니다." />}>
            <TextInput type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
          </Field>
          <Button variant="outline" disabled={!hasWrite || !endDate || end.isPending} onClick={() => void finish()}>이 날까지로 끝내기</Button>
        </div>
      ) : null}
      </div> : null}
      {editing ? (
        <div className="border-t border-ui-border px-4 py-3.5 md:px-[18px]">
          {item.needs_attribute_confirmation ? <p className="mb-2 text-caption text-text-secondary">저장하면 표시된 주기와 금액을 확인한 것으로 기록합니다. 빈 값도 그대로 확인할 수 있습니다.</p> : null}
          <CommitmentForm initial={formFrom(item)} submitLabel="고친 내용 저장" pending={update.isPending} onSubmit={(form) => void save(form)} onCancel={onDone} />
        </div>
      ) : null}
      <ConfirmDanger
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="정기 지급 지우기"
        description={`'${bundleName(item)}' 묶음을 지웁니다. 속했던 거래 ${item.member_transaction_count}건은 약정이 아닌 수시 지출로 돌아가고, 주기·금액·조정 가능성 기록이 사라집니다. 끝난 약정이라면 지우지 말고 "끝내기"를 쓰세요.`}
        confirmPhrase="지우기"
        confirmLabel="지우기"
        pending={remove.isPending}
        onConfirm={() => void destroy()}
      />
    </li>
  )
}

type ListFilter = 'active' | 'ended' | 'all' | 'pending' | 'low'

/** 정기 지급 묶음 등록·고치기·끝내기 (2.2 지급 형태 "약정"). 후보를 자동으로 등록하지 않는다. */
export function RecurringCommitmentsEditor({ today }: { today: string }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const commitments = useRecurringCommitments()
  const create = useCreateRecurringCommitment()
  const hasWrite = useWriteAccess()
  const state = searchParams.get('state')
  const filter: ListFilter = searchParams.get('confirmation') === 'pending' ? 'pending'
    : searchParams.get('observation') === 'low' ? 'low' : state === 'ended' || state === 'all' ? state : 'active'
  const [selected, setSelected] = useState<number[]>([])
  const [selecting, setSelecting] = useState(false)
  const status = useDataStatus()
  const endPeriod = status.data?.in_progress_period ?? status.data?.as_of.last_closed_period ?? null
  const months = endPeriod ? lastMonths(endPeriod, 12) : []
  const history = useSpendCube(months.length ? { group_by: ['period', 'recurring_commitment_id'], commitment_kind: 'recurring', start_period: months[0], end_period: months[months.length - 1], limit: 2000 } : null)
  const amountsById = new Map<number, Map<string, { amount: number; count: number }>>()
  for (const row of history.data?.rows ?? []) {
    if (row.recurring_commitment_id == null || !row.period) continue
    const byPeriod = amountsById.get(row.recurring_commitment_id) ?? new Map<string, { amount: number; count: number }>()
    byPeriod.set(row.period, { amount: row.amount, count: row.transaction_count })
    amountsById.set(row.recurring_commitment_id, byPeriod)
  }
  const search = searchParams.get('search') ?? ''
  const creating = searchParams.get('new') === '1'
  const editId = Number(searchParams.get('edit')) || null
  const prefill: FormState = {
    ...EMPTY_FORM,
    match_scope: searchParams.get('merchant') ? 'merchant' : searchParams.get('category_major') ? 'category' : 'merchant',
    merchant: searchParams.get('merchant') ?? '',
    category_major: searchParams.get('category_major') ?? '',
    category_minor: searchParams.get('category_minor') ?? '',
  }

  function setParams(updates: Record<string, string | null>) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      for (const [key, value] of Object.entries(updates)) {
        if (value === null) next.delete(key)
        else next.set(key, value)
      }
      return next
    }, { replace: true })
  }

  async function add(form: FormState) {
    if (!hasWrite) return
    try {
      const created = await create.mutateAsync(requestFrom(form))
      toast.success('정기 지급을 등록했습니다', { description: `속한 거래 ${created.member_transaction_count}건` })
      setParams({ new: null, merchant: null, category_major: null, category_minor: null })
    } catch (error) {
      toast.error('등록하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  const renamed = useRecurringRenamedCandidates(false)
  const items = commitments.data?.items ?? []
  const visible = items
    .filter((item) => filter === 'all' || (filter === 'low' ? item.low_observation : filter === 'pending' ? item.needs_attribute_confirmation : filter === 'ended' ? isEnded(item, today) : !isEnded(item, today)) || item.id === editId)
    .filter((item) => !search || bundleName(item).includes(search))
    .sort((a, b) => Number(isEnded(a, today)) - Number(isEnded(b, today)) || bundleName(a).localeCompare(bundleName(b), 'ko'))

  // 후보 구역이 나중에 목록 위로 끼어들지 않게 둘을 함께 기다린다.
  if (commitments.isLoading || renamed.isLoading) return <PageBody><Section level={3} title="묶음 목록"><RowsSkeleton rows={9} height={65} /></Section></PageBody>

  return (
    <PageBody>
      <RecurringRenamedCandidates />
      <Section
        level={3}
        title="묶음 목록"
        help="칸은 그 달에 거래가 있었는지 보여 줍니다. 사람이 등록한 거래처나 카테고리 단위의 정기 지급입니다. 묶음에 속한 지출은 약정 지급으로 집계됩니다. 주기·금액·끝은 묶음의 속성이며 거래마다 묻지 않습니다."
        action={<>
          <Button variant="outline" aria-pressed={selecting} disabled={!hasWrite || !items.length} onClick={() => { setSelecting(!selecting); setSelected([]) }}><ListChecks aria-hidden="true" className="size-4" />{selecting ? '고르기 끝내기' : '골라서 정리'}</Button>
          {creating ? null : <Button disabled={!hasWrite} onClick={() => setParams({ new: '1' })}><Plus aria-hidden="true" className="size-4" />새 정기 지급 등록</Button>}
        </>}
      >
        {creating ? (
          <Panel className="p-4 md:p-5">
            <CommitmentForm
              key={`${prefill.merchant}-${prefill.category_major}-${prefill.category_minor}`}
              initial={prefill}
              submitLabel="정기 지급 등록"
              primary
              pending={create.isPending}
              onSubmit={(form) => void add(form)}
              onCancel={() => setParams({ new: null, merchant: null, category_major: null, category_minor: null })}
            />
          </Panel>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Chips
            label="정기 지급 보기"
            options={([
              { value: 'active', label: '진행 중', count: items.filter((item) => !isEnded(item, today)).length },
              { value: 'pending', label: '확인 필요', count: commitments.data?.pending_confirmation_count ?? 0 },
              { value: 'low', label: '기록 1회뿐', count: items.filter((item) => item.low_observation).length },
              { value: 'ended', label: '끝난 것', count: items.filter((item) => isEnded(item, today)).length },
              { value: 'all', label: '모두' },
            ] satisfies Array<ChipOption<ListFilter>>).filter((option) => option.count !== 0 || option.value === filter || option.value === 'active')}
            value={filter}
            onChange={(next) => setParams({
              observation: next === 'low' ? 'low' : null,
              confirmation: next === 'pending' ? 'pending' : null,
              state: next === 'ended' || next === 'all' ? next : null,
            })}
          />
          <TextInput aria-label="묶음 찾기" placeholder="묶음 이름 검색" value={search} onChange={(event) => setParams({ search: event.target.value || null })} className="w-44 max-w-full" />
        </div>
        <RecurringCleanupControls selecting={selecting} items={items} visibleIds={visible.map((item) => item.id)} selected={selected} setSelected={setSelected} suggestions={commitments.data?.merge_suggestions ?? []} />
        {commitments.error ? (
          <ErrorState message={loadErrorMessage(commitments.error)} onRetry={() => void commitments.refetch()} />
        ) : visible.length === 0 ? (
          <Panel className="p-5"><EmptyState message={items.length === 0 ? '등록된 정기 지급이 없습니다. 지출 분류의 "정기" 단추나 위 단추로 등록합니다.' : '조건에 맞는 정기 지급이 없습니다.'} /></Panel>
        ) : (
          <Panel>
            <div aria-hidden="true" className={cn(ROW, 'hidden border-b border-ui-border bg-bg-side py-2 text-caption text-muted-foreground md:grid')}>
              <span>묶음</span>
              <span className="tnum grid grid-cols-12 gap-[3px] text-center text-micro">{months.map((month) => <span key={month}>{Number(month.slice(5))}</span>)}</span>
              <span className="text-right">마지막 금액</span><span className="w-[58px]" />
            </div>
            <ul aria-label="정기 지급 묶음">
              {visible.map((item) => (
                <CommitmentRow
                  key={item.id}
                  item={item}
                  months={months}
                  amounts={history.data || (status.data && !months.length) ? amountsById.get(item.id) ?? new Map() : null}
                  amountsLoading={status.isLoading || history.isLoading}
                  today={today}
                  selected={selected.includes(item.id)}
                  onSelect={selecting ? () => setSelected((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id]) : undefined}
                  editing={editId === item.id}
                  startEditing={() => setParams({ edit: String(item.id) })}
                  onDone={() => setParams({ edit: null })}
                />
              ))}
            </ul>
          </Panel>
        )}
      </Section>
    </PageBody>
  )
}
