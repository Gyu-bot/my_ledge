import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Fragment, useMemo, useState, type ComponentType } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, CheckCircle2, CircleAlert, CircleHelp, CircleMinus, ChevronRight, Link2Off } from 'lucide-react'
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { TitledCard } from '../../components/ui/card'
import { NativeSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/switch'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { formatNetWon } from '../../ds/format'
import { useCommitments, useDataStatus } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import { cn } from '../../lib/utils'
import type { CommitmentItem, CommitmentItemKind, ObservationState } from '../../types/readSurface'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { ADJUSTABILITY_SOURCE_TEXT, ADJUSTABILITY_TEXT } from '../classification/labels'
import { TransactionIdRows } from '../transactions/TransactionRows'
import { InstallmentRoadmap, MonthlyBurdenBreakdown } from './CommitmentVisuals'

/** 관측 상태 — 계획 3.1의 세 상태와 API의 두 상태. "미납"이라는 말은 쓰지 않는다. */
const OBSERVATION_TEXT: Record<ObservationState, string> = {
  observed: '관측됨',
  expected_not_observed: '주기상 있어야 하는데 관측 안 됨',
  unlinked_transaction_present: '거래는 있으나 연결 미확인',
  not_expected: '이 달에는 예정 없음',
  not_determinable: '판단할 기록 없음',
}

const SHORT_OBSERVATION_TEXT: Record<ObservationState, string> = {
  observed: '관측됨',
  expected_not_observed: '관측 안 됨',
  unlinked_transaction_present: '연결 미확인',
  not_expected: '예정 없음',
  not_determinable: '판단 불가',
}

const NEUTRAL_OBSERVATION_BADGE = 'border-ui-border bg-muted text-muted-foreground'
const OBSERVATION_STYLE: Record<ObservationState, { variant: 'accent' | 'warn' | 'outline'; Icon: ComponentType<{ className?: string }> }> = {
  observed: { variant: 'accent', Icon: CheckCircle2 },
  expected_not_observed: { variant: 'warn', Icon: CircleAlert },
  unlinked_transaction_present: { variant: 'warn', Icon: Link2Off },
  not_expected: { variant: 'outline', Icon: CircleMinus },
  not_determinable: { variant: 'outline', Icon: CircleHelp },
}

const STATE_ORDER: ObservationState[] = ['observed', 'expected_not_observed', 'unlinked_transaction_present', 'not_expected', 'not_determinable']
const KIND_ORDER: CommitmentItemKind[] = ['loan', 'installment', 'recurring']
const KIND_TEXT: Record<CommitmentItemKind, string> = { loan: '대출', installment: '할부', recurring: '정기 결제' }
const EMPTY_ITEMS: CommitmentItem[] = []
type KindFilter = 'all' | CommitmentItemKind
type StateFilter = 'all' | ObservationState

function isKindFilter(value: string | null): value is KindFilter {
  return value === 'all' || value === 'loan' || value === 'installment' || value === 'recurring'
}

function isStateFilter(value: string | null): value is StateFilter {
  return value === 'all' || STATE_ORDER.some((state) => state === value)
}

function burdenText(item: CommitmentItem): string {
  if (item.monthly_burden == null) return '기록 없음'
  return formatNetWon(item.monthly_burden)
}

function burdenBasis(item: CommitmentItem): string {
  switch (item.monthly_burden_basis) {
    case 'recorded_monthly_payment':
      if (item.monthly_burden_source === 'manual') return '대출 월 상환액 (직접 입력한 값)'
      if (item.monthly_burden_source === 'estimated_from_linked_transactions') return '저장된 자동 추정값 · 재계산 시 월 흐름표의 원화 대출 지급 순액 기준'
      if (item.monthly_burden_source === 'calculated_from_loan_terms') return '원리금균등 약정 조건(원금·금리·만기)으로 계산한 값'
      return '대출 스냅샷의 월 상환액'
    case 'plan_monthly_amount':
      return '할부 계획의 월 금액'
    case 'last_observed_closed_month':
      return item.last_observed_period ? `${formatPeriodKo(item.last_observed_period)}에 관측된 묶음 합계` : '최근 마감월에 관측된 묶음 합계'
    default:
      if (item.cycle === 'yearly' || item.cycle === 'n_times') return '매달 나가는 약정이 아니라 월 부담을 내지 않습니다'
      return '월 금액이 기록되지 않았습니다'
  }
}

function countText(item: CommitmentItem): string {
  if (item.kind === 'installment' && item.total_count != null) {
    return item.remaining_count != null ? `남은 회차 ${item.remaining_count}회 / 전체 ${item.total_count}회` : `전체 ${item.total_count}회`
  }
  if (item.cycle === 'n_times' && item.total_count != null) {
    return item.remaining_count != null ? `남은 횟수 ${item.remaining_count}회 / 전체 ${item.total_count}회` : `전체 ${item.total_count}회`
  }
  return '남은 회차 기록 없음'
}

function endText(item: CommitmentItem): string {
  if (!item.end_date) return '종료 시점 기록 없음'
  const label = item.kind === 'loan' ? '만기' : item.kind === 'installment' ? '마지막 회차 예정일' : '종료일'
  return `${label} ${formatDateKo(item.end_date)}`
}

function adjustabilityText(item: CommitmentItem): string {
  if (item.kind !== 'recurring') return '보호 (대출·할부는 끝날 때까지 고정)'
  if (item.adjustability === 'undecided') {
    const counts = item.category_commitment_member_counts
    const inherited = (['protected', 'adjustable'] as const).flatMap((value) =>
      counts?.[value] ? [`${ADJUSTABILITY_TEXT[value]} ${counts[value]}건`] : [],
    )
    const summary = inherited.length ? ` · ${ADJUSTABILITY_SOURCE_TEXT.category_commitment} ${inherited.join(', ')} (전체 기간)` : ''
    return `미정 (묶음에 기록된 값 없음)${summary}`
  }
  return `${item.adjustability_label} (묶음에서 정함)`
}

function editLink(item: CommitmentItem): { to: string; label: string } {
  if (item.kind === 'loan') return { to: '/data/loans', label: '대출 화면에서 열기' }
  if (item.kind === 'installment') return { to: '/data/installments', label: '할부 화면에서 열기' }
  return { to: `/data/nature?tab=recurring${item.source_id != null ? `&edit=${item.source_id}` : ''}`, label: item.needs_attribute_confirmation ? '주기·금액 확인하기' : '정기 지급 고치기' }
}

function ObservationBlock({ item }: { item: CommitmentItem }) {
  const [open, setOpen] = useState(false)
  const observation = item.observation
  const style = OBSERVATION_STYLE[observation.state]
  const ids = observation.transaction_ids
  const unlinked = observation.state === 'unlinked_transaction_present'
  const observationHelp = observation.state === 'expected_not_observed'
    ? `연결된 거래가 기록에 없다는 뜻입니다. 지급하지 않았다는 뜻은 아닙니다. 해당 거래가 있으면 ${item.kind === 'recurring' ? '묶음의 거래처·카테고리·기간을' : '연결을'} 확인하세요.`
    : unlinked ? '할부로 표시됐지만 할부 계획에 연결되지 않은 거래입니다. 연결은 사람이 확인한 뒤에만 합니다.' : undefined
  return (
    <div className="mt-2 rounded-md border border-border-subtle bg-bg-inset px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption">
        <span className="text-text-muted">{observation.period ? formatPeriodKo(observation.period) : '이 달'}</span>
        <Badge variant={style.variant} className={cn('items-center gap-1', style.variant === 'outline' && NEUTRAL_OBSERVATION_BADGE)}>
          <style.Icon className="h-3 w-3" aria-hidden="true" />
          {OBSERVATION_TEXT[observation.state]}
        </Badge>
        {observation.state !== 'expected_not_observed' && <span className="text-text-muted">{observation.reason_label}</span>}
        <InfoTooltip label={OBSERVATION_TEXT[observation.state]} content={observation.state === 'expected_not_observed'
          ? [observation.reason_label, observationHelp].filter(Boolean).join(' ') : observationHelp} />
        {observation.observed_transaction_count > 0 ? (
          <span className="tnum text-text-secondary">관측 {formatNetWon(observation.observed_amount)} · {observation.observed_transaction_count}건</span>
        ) : null}
      </div>
      {ids.length > 0 ? (
        <div className="mt-1.5">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="inline-flex items-center gap-1 text-caption font-medium text-transfer hover:underline"
          >
            {unlinked ? `연결 미확인 거래 ${ids.length}건 보기` : `연결된 거래 ${ids.length}건 보기`}
            <ArrowRight className={open ? 'h-3 w-3 rotate-90' : 'h-3 w-3'} />
          </button>
          {open ? (
            <div className="mt-1.5 space-y-1.5">
              <TransactionIdRows ids={ids} caption={`${item.name} ${unlinked ? '연결 미확인' : '연결된'} 거래`} />
              {unlinked ? (
                <Link to="/data/installments?linked=unlinked" className="text-caption text-transfer hover:underline">할부 화면에서 연결</Link>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function CommitmentDetails({ item }: { item: CommitmentItem }) {
  const link = editLink(item)
  return (
    <div className="border-l-2 border-accent-border p-2">
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-caption sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">월 부담 근거</dt>
          <dd>{burdenBasis(item)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">조정 가능성</dt>
          <dd>{adjustabilityText(item)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">남은 회차와 종료 시점</dt>
          <dd className="tnum">{countText(item)} · {endText(item)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">주기</dt>
          <dd>{item.cycle ? item.cycle_label : '주기 기록 없음'}</dd>
        </div>
      </dl>
      <ObservationBlock item={item} />
      <Link to={link.to} className="mt-2 inline-flex items-center gap-1 text-caption font-medium text-transfer hover:underline">
        {link.label}<ArrowRight className="size-3" aria-hidden="true" />
      </Link>
    </div>
  )
}

const COLUMNS: ColumnDef<CommitmentItem>[] = [
  {
    id: 'name',
    header: '약정',
    cell: ({ row }) => {
      const item = row.original
      return (
        <Button size="sm" variant="ghost" className="-ml-0.5 w-full min-w-0 justify-start gap-1 px-0.5 text-left" aria-expanded={row.getIsExpanded()} aria-label={`${item.name} 약정 상세`} onClick={row.getToggleExpandedHandler()}>
          <ChevronRight aria-hidden="true" className={cn('size-3.5 shrink-0', row.getIsExpanded() && 'rotate-90')} />
          <span className="min-w-0">
            <span className="block truncate text-xs leading-4 sm:text-sm" title={item.name}>{item.name}</span>
            <span className="block truncate text-[10px] leading-3 text-muted-foreground">
              {KIND_TEXT[item.kind]}{item.lifecycle !== 'active' ? item.lifecycle === 'ended' ? ' · 끝남' : ' · 상태 불명' : ''}
              {item.needs_attribute_confirmation ? ' · 확인 필요' : ''}
            </span>
          </span>
        </Button>
      )
    },
  },
  { id: 'burden', header: '월 부담', cell: ({ row }) => <span className="tnum font-medium">{burdenText(row.original)}</span> },
  {
    id: 'adjustability',
    header: '조정 가능성',
    cell: ({ row }) => {
      const text = adjustabilityText(row.original)
      const summary = row.original.kind === 'recurring' ? text.replace(' (묶음에 기록된 값 없음)', '').replace(' (묶음에서 정함)', '').replace(' (전체 기간)', '') : '보호'
      return <span className="block truncate" title={text}>{summary}</span>
    },
  },
  {
    id: 'observation',
    header: '관측 상태',
    cell: ({ row }) => {
      const state = row.original.observation.state
      const style = OBSERVATION_STYLE[state]
      return <Badge variant={style.variant} className={cn('max-w-full items-center gap-1 px-1.5', style.variant === 'outline' && NEUTRAL_OBSERVATION_BADGE)} title={OBSERVATION_TEXT[state]}>
        <style.Icon className="hidden size-3 shrink-0 sm:block" aria-hidden="true" />
        <span className="sr-only">{OBSERVATION_TEXT[state]}</span><span aria-hidden="true">{SHORT_OBSERVATION_TEXT[state]}</span>
      </Badge>
    },
  },
]

function CommitmentTable({ items }: { items: CommitmentItem[] }) {
  const table = useReactTable({
    data: items,
    columns: COLUMNS,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (item) => item.commitment_key,
    getRowCanExpand: () => true,
    autoResetExpanded: false,
  })
  return (
    <Table className="border-t border-ui-border">
      <TableCaption>약정</TableCaption>
      <TableHeader>
        {table.getHeaderGroups().map((group) => <TableRow key={group.id}>
          {group.headers.map((header) => <TableHead key={header.id} className={cn(
            header.id === 'name' && 'w-[42%] sm:w-[29%]',
            header.id === 'burden' && 'w-[25%] sm:w-[20%]',
            header.id === 'adjustability' && 'hidden w-[30%] sm:table-cell',
          )}>{flexRender(header.column.columnDef.header, header.getContext())}</TableHead>)}
        </TableRow>)}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map((row) => <Fragment key={row.id}>
          <TableRow className="h-10">
            {row.getVisibleCells().map((cell) => (
              <TableCell key={cell.id} className={cn('py-0', cell.column.id === 'adjustability' && 'hidden sm:table-cell')}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </TableCell>
            ))}
          </TableRow>
          {row.getIsExpanded() && <TableRow>
            <TableCell colSpan={COLUMNS.length} className="bg-muted/50">
              <section aria-label={`${row.original.name} 상세`}>
                <div className="flex flex-wrap gap-1 pb-1.5">
                  <Badge>{KIND_TEXT[row.original.kind]}</Badge>
                  <Badge>{row.original.lifecycle === 'active' ? '진행 중' : row.original.lifecycle === 'ended' ? '끝남' : '상태 확인 불가'}</Badge>
                  {row.original.needs_attribute_confirmation && <Badge variant="warn">확인 필요</Badge>}
                </div>
                <CommitmentDetails item={row.original} />
              </section>
            </TableCell>
          </TableRow>}
        </Fragment>)}
      </TableBody>
    </Table>
  )
}

function sortItems(items: CommitmentItem[]): CommitmentItem[] {
  return [...items].sort((a, b) => {
    const active = Number(b.lifecycle === 'active') - Number(a.lifecycle === 'active')
    if (active !== 0) return active
    const kind = KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
    if (kind !== 0) return kind
    return (b.monthly_burden ?? 0) - (a.monthly_burden ?? 0)
  })
}

/** 약정 현황 (Implentation-plan.md 3.1, Q4) — 기록된 약정의 속성과 한 달의 관측 여부. 전망이 아니다. */
export function CommitmentsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const status = useDataStatus()
  const closed = status.data?.closed_periods ?? []
  const inProgress = status.data?.in_progress_period ?? null
  const choices = [...(inProgress ? [inProgress] : []), ...[...closed].reverse()]
  const requested = searchParams.get('period')
  const period = requested && choices.includes(requested) ? requested : null
  const commitments = useCommitments(period)
  const kindParam = searchParams.get('kind')
  const stateParam = searchParams.get('state')
  const kind: KindFilter = isKindFilter(kindParam) ? kindParam : 'all'
  const stateFilter: StateFilter = isStateFilter(stateParam) ? stateParam : 'all'
  const showEnded = searchParams.get('ended') === '1'
  const pendingOnly = searchParams.get('confirmation') === 'pending'

  function setParam(key: string, value: string | null) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (value === null) next.delete(key)
      else next.set(key, value)
      return next
    }, { replace: true })
  }

  const data = commitments.data?.data
  const shownPeriod = data?.period ?? period
  const items = data?.items ?? EMPTY_ITEMS
  const allCounts = new Map(STATE_ORDER.map((state) => [
    state, items.filter((item) => item.observation.state === state).length,
  ]))
  const endedCount = items.filter((item) => item.lifecycle !== 'active').length
  const visible = useMemo(() => sortItems(items).filter(
    (item) =>
      (pendingOnly || showEnded || item.lifecycle === 'active') &&
      (!pendingOnly || item.needs_attribute_confirmation) &&
      (kind === 'all' || item.kind === kind) &&
      (stateFilter === 'all' || item.observation.state === stateFilter),
  ), [items, kind, pendingOnly, showEnded, stateFilter])
  const counts = STATE_ORDER.map((state) => ({
    state,
    count: items.filter((item) => (pendingOnly || showEnded || item.lifecycle === 'active') && (!pendingOnly || item.needs_attribute_confirmation) && (kind === 'all' || item.kind === kind) && item.observation.state === state).length,
  }))

  const picker = choices.length > 0 ? (
    <label className="flex items-center gap-2 text-caption text-text-muted">
      관측을 볼 달
      <NativeSelect aria-label="관측을 볼 달" value={shownPeriod ?? ''} onChange={(event) => setParam('period', event.target.value)}>
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {formatPeriodKo(choice)}{choice === inProgress ? ' (진행월 · 부분 기록)' : ''}
          </option>
        ))}
      </NativeSelect>
    </label>
  ) : null

  return (
    <>
      <PageHeader title="약정" controls={picker}
        help={data ? <>기록된 약정의 속성과 거래 관측 기록입니다. ‘관측 안 됨’은 연결된 거래가 기록에 없다는 뜻이고, 지급하지 않았다는 뜻이 아닙니다.
          {data.period_month_status === 'in_progress' ? ' 진행월은 아직 다 오지 않은 달이라 ‘관측 안 됨’을 판단하지 않습니다.' : ''}
        </> : undefined}
      />

      {commitments.isLoading ? (
        <TitledCard title="약정 목록"><ListSkeleton rows={6} /></TitledCard>
      ) : commitments.error || !data ? (
        <TitledCard title="약정 목록">
          <ErrorState message={loadErrorMessage(commitments.error)} onRetry={() => void commitments.refetch()} />
        </TitledCard>
      ) : items.length === 0 ? (
        <TitledCard title="약정 목록">
          <EmptyState
            message="기록된 약정이 없습니다. 대출과 할부는 가져온 자료와 할부 화면에서, 정기 지급은 작업대에서 직접 등록합니다."
            actionLabel="정기 지급 등록하러 가기"
            actionTo="/data/nature?tab=recurring"
          />
        </TitledCard>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <MonthlyBurdenBreakdown items={items} total={data.totals.monthly_burden_recorded} />
            <TitledCard title={shownPeriod ? `${formatPeriodKo(shownPeriod)} 관측된 약정 지급` : '관측된 약정 지급'} description="월 흐름표의 약정 지급과 같은 거래의 합계">
              <p className="tnum text-kpi font-semibold">{data.totals.observed_committed_total == null ? '기록 없음' : formatNetWon(data.totals.observed_committed_total)}</p>
              <dl aria-label="약정별 관측 상태 요약" className="mt-2 grid grid-cols-3 gap-2">
                {(['observed', 'expected_not_observed', 'unlinked_transaction_present'] as const).map((state) => (
                  <div key={state} className="min-w-0 rounded-md bg-muted px-2.5 py-2">
                    <dt className="break-keep text-caption text-muted-foreground">{SHORT_OBSERVATION_TEXT[state]}</dt>
                    <dd className="tnum text-sm font-semibold">{allCounts.get(state)}개</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-caption text-muted-foreground">예정 없음 {allCounts.get('not_expected')}개 · 판단 불가 {allCounts.get('not_determinable')}개</p>
            </TitledCard>
          </div>
          <InstallmentRoadmap items={items} />

          {commitments.data && commitments.data.status !== 'ok' && commitments.data.status_reasons.length > 0 ? (
            <div className="rounded-md border border-warn-border bg-warn-bg px-3 py-2 text-caption text-warn">
              <ul className="list-inside list-disc">
                {commitments.data.status_reasons.map((reason) => (
                  <li key={reason.code}>{reason.label}{reason.detail ? ` — ${reason.detail}` : ''}</li>
                ))}
              </ul>
              {commitments.data.status_reasons.some((reason) => reason.code === 'commitment_attributes_missing') ? (
                <Link to="/data/nature?tab=recurring" className="mt-1 inline-flex items-center gap-0.5 font-medium hover:underline">
                  정기 지급의 주기·조정 가능성 정하러 가기
                  <ArrowRight className="h-3 w-3" />
                </Link>
              ) : null}
            </div>
          ) : null}

          {data.pending_confirmation_count > 0 ? (
            <p className="rounded-md border border-ui-border bg-muted px-3 py-2 text-caption text-text-secondary">
              예전 분류에서 옮긴 정기 지급 {data.pending_confirmation_count}개의 주기·금액 확인이 필요합니다. 끝난 약정도 포함합니다.
              {' '}<Link to="/data/nature?tab=recurring&confirmation=pending" className="text-transfer hover:underline">확인할 정기 지급 열기</Link>
            </p>
          ) : null}
          <TitledCard
            title="약정 목록"
            summary={`${visible.length}개 표시 · 대출 ${items.filter((item) => item.kind === 'loan').length} · 할부 ${items.filter((item) => item.kind === 'installment').length} · 정기 지급 ${items.filter((item) => item.kind === 'recurring').length}`}
          >
            <div className="mb-3 flex flex-col gap-2">
              <div role="group" aria-label="종류로 거르기" className="flex flex-wrap gap-1.5">
                {(['all', ...KIND_ORDER] as KindFilter[]).map((value) => (
                  <Button
                    key={value}
                    variant={kind === value ? 'secondary' : 'outline'}
                    size="sm"
                    aria-pressed={kind === value}
                    onClick={() => setParam('kind', value === 'all' ? null : value)}
                    className={cn('text-caption', kind === value && 'border border-accent-border bg-bg-selected text-accent')}
                  >
                    {value === 'all' ? '모든 종류' : KIND_TEXT[value]}
                  </Button>
                ))}
              </div>
              <div role="group" aria-label="관측 상태로 거르기" className="flex flex-wrap gap-1.5">
                <Button
                  variant={stateFilter === 'all' ? 'secondary' : 'outline'}
                  size="sm"
                  aria-pressed={stateFilter === 'all'}
                  onClick={() => setParam('state', null)}
                  className={cn('text-caption', stateFilter === 'all' && 'border border-accent-border bg-bg-selected text-accent')}
                >
                  모든 상태
                </Button>
                {counts.map(({ state, count }) => {
                  const style = OBSERVATION_STYLE[state]
                  return (
                    <Button
                      key={state}
                      variant={stateFilter === state ? 'secondary' : 'outline'}
                      size="sm"
                      aria-pressed={stateFilter === state}
                      aria-label={`${OBSERVATION_TEXT[state]} ${count}`}
                      title={OBSERVATION_TEXT[state]}
                      onClick={() => setParam('state', stateFilter === state ? null : state)}
                      className={cn('whitespace-nowrap text-caption', stateFilter === state && 'border border-accent-border bg-bg-selected text-accent')}
                    >
                      <style.Icon className="h-3 w-3" aria-hidden="true" />
                      {SHORT_OBSERVATION_TEXT[state]} <span className="tnum">{count}</span>
                    </Button>
                  )
                })}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                <label className="inline-flex items-center gap-2 text-caption">
                  <Switch checked={pendingOnly} onCheckedChange={(value) => setParam('confirmation', value ? 'pending' : null)} />
                  확인 필요한 약정만 보기 ({data.pending_confirmation_count})
                </label>
                {endedCount > 0 && <label className="inline-flex items-center gap-2 text-caption">
                  <Switch checked={showEnded} onCheckedChange={(value) => setParam('ended', value ? '1' : null)} />
                  끝난 약정도 보기 ({endedCount})
                </label>}
              </div>
            </div>
            {visible.length === 0 ? (
              <EmptyState message="조건에 맞는 약정이 없습니다." />
            ) : (
              <CommitmentTable items={visible} />
            )}
          </TitledCard>
        </div>
      )}
    </>
  )
}
