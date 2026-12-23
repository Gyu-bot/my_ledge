import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { NativeSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/switch'
import { formatNetWon } from '../../ds/format'
import { Chips, Figures, Notice, PageBody, Panel, Section, type ChipOption } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useCommitments, useDataStatus } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import type { CommitmentItem, CommitmentItemKind, CommitmentSectionTotal, ObservationState } from '../../types/readSurface'
import { MonthStepper, MonthStepperSkeleton } from '../analysis/MonthStepper'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { FixedList, LoanLegend, LoanList, OpenList } from './CommitmentSections'
import { KIND_ORDER, KIND_TEXT, OBSERVATION_STYLE, OBSERVATION_TEXT, SECTION_ORDER, SECTION_TEXT, SHORT_OBSERVATION_TEXT, STATE_ORDER } from './commitmentText'

const EMPTY_ITEMS: CommitmentItem[] = []
const FIGURE_SECTIONS = [['loan', '대출 월 상환액'], ['fixed_term', '끝이 있는 약정의 월 금액'], ['open_ended', '계속되는 약정의 월 금액']] as const
type KindFilter = 'all' | CommitmentItemKind
type StateFilter = 'all' | ObservationState

function isKindFilter(value: string | null): value is KindFilter {
  return value === 'all' || value === 'loan' || value === 'installment' || value === 'recurring'
}

function isStateFilter(value: string | null): value is StateFilter {
  return value === 'all' || STATE_ORDER.some((state) => state === value)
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

/** 월 금액에서 빠진 약정이 있을 때만 적는다. */
function sectionNote(total: CommitmentSectionTotal | undefined): string | undefined {
  if (!total) return undefined
  const left = [
    total.no_amount_count ? `금액 없는 ${total.no_amount_count}건` : null,
    total.unknown_count ? `상태를 모르는 ${total.unknown_count}건` : null,
  ].filter(Boolean)
  return left.length ? `${left.join(', ')} 제외` : undefined
}

/** 약정 (T086, Q4) — 대출·끝이 있는 약정·계속되는 약정으로 나눈 기록. 전망이 아니다. */
export function CommitmentsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const status = useDataStatus()
  const closed = status.data?.closed_periods ?? []
  const inProgress = status.data?.in_progress_period ?? null
  const choices = [...(inProgress ? [inProgress] : []), ...closed]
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

  const response = commitments.data
  const data = response?.data
  const shownPeriod = data?.period ?? period
  const items = data?.items ?? EMPTY_ITEMS
  const endedCount = items.filter((item) => item.lifecycle !== 'active').length
  /** 관측 상태만 빼고 거른 목록 — 상태 칩의 건수에 쓴다. */
  const scoped = useMemo(() => sortItems(items).filter((item) =>
    (pendingOnly || showEnded || item.lifecycle === 'active') &&
    (!pendingOnly || item.needs_attribute_confirmation) &&
    (kind === 'all' || item.kind === kind)), [items, kind, pendingOnly, showEnded])
  const visible = scoped.filter((item) => stateFilter === 'all' || item.observation.state === stateFilter)
  const filtered = kind !== 'all' || stateFilter !== 'all' || pendingOnly
  const stateOptions: Array<ChipOption<StateFilter>> = [
    { value: 'all', label: '모든 상태', count: scoped.length },
    ...STATE_ORDER.flatMap((state) => {
      const count = scoped.filter((item) => item.observation.state === state).length
      return count === 0 && stateFilter !== state ? [] : [{ value: state, label: SHORT_OBSERVATION_TEXT[state], count, ariaLabel: `${OBSERVATION_TEXT[state]} ${count}`, icon: OBSERVATION_STYLE[state].Icon }]
    }),
  ]

  const picker = choices.length > 0 ? (
    <MonthStepper label="기록을 볼 달" periods={choices} inProgress={inProgress} value={shownPeriod} onChange={(next) => setParam('period', next)} />
  ) : status.isLoading ? <MonthStepperSkeleton /> : null

  const totals = new Map((data?.section_totals ?? []).map((total) => [total.section, total]))
  const month = shownPeriod ? `${Number(shownPeriod.slice(5))}월` : '이 달'
  const reasons = response && response.status !== 'ok' ? response.status_reasons : []

  return (
    <>
      <PageHeader title="약정" controls={picker}
        help={data ? <>{response?.as_of.transaction_as_of ? `${formatDateKo(response.as_of.transaction_as_of)}까지 ` : ''}기록된 약정의 속성과 거래 기록입니다. ‘기록 없음’은 연결된 거래가 기록에 없다는 뜻이고, 지급하지 않았다는 뜻이 아닙니다.
          {data.period_month_status === 'in_progress' ? ' 진행월은 아직 다 오지 않은 달이라 ‘기록 없음’을 판단하지 않습니다.' : ''}
        </> : undefined}
      />

      {commitments.isLoading ? (
        <Panel className="p-5" role="status" aria-label="약정을 불러오는 중"><ListSkeleton rows={6} /></Panel>
      ) : commitments.error || !data ? (
        <Panel><ErrorState message={loadErrorMessage(commitments.error)} onRetry={() => void commitments.refetch()} /></Panel>
      ) : items.length === 0 ? (
        <Panel>
          <EmptyState
            message="기록된 약정이 없습니다."
            actionLabel="정기 지급 등록하기"
            actionTo="/cleanup/recurring"
          />
        </Panel>
      ) : (
        <PageBody>
          <div className="grid gap-4">
            <Figures label="약정 요약" items={[
              ...FIGURE_SECTIONS.flatMap(([section, label]) => {
                const total = totals.get(section)
                return total?.included_count ? [{ label, value: formatNetWon(total.monthly_burden), note: sectionNote(total) }] : []
              }),
              { label: `${month}에 기록된 약정 지급`, value: data.totals.observed_committed_total == null ? '기록 없음' : formatNetWon(data.totals.observed_committed_total), help: '홈의 월 흐름에 있는 약정 지급과 같은 거래입니다.' },
            ]} />
            <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
              <Chips label="기록 상태로 거르기" options={stateOptions} value={stateFilter} onChange={(value) => setParam('state', value === 'all' || value === stateFilter ? null : value)} />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-caption">
                {data.pending_confirmation_count > 0 || pendingOnly ? <label className="inline-flex items-center gap-2"><Switch checked={pendingOnly} onCheckedChange={(value) => setParam('confirmation', value ? 'pending' : null)} />확인 필요한 약정만 ({data.pending_confirmation_count})</label> : null}
                {endedCount > 0 ? <label className="inline-flex items-center gap-2"><Switch checked={showEnded} onCheckedChange={(value) => setParam('ended', value ? '1' : null)} />끝난 약정도 보기 ({endedCount})</label> : null}
                <NativeSelect aria-label="종류로 거르기" value={kind} onChange={(event) => setParam('kind', event.target.value === 'all' ? null : event.target.value)}>
                  <option value="all">모든 종류</option>
                  {KIND_ORDER.map((value) => <option key={value} value={value}>{KIND_TEXT[value]}</option>)}
                </NativeSelect>
              </div>
            </div>
            {reasons.length > 0 || data.pending_confirmation_count > 0 ? (
              <Notice className="grid gap-1">
                {reasons.map((reason) => <p key={reason.code}>{reason.label}{reason.detail ? ` (${reason.detail})` : ''}</p>)}
                {reasons.some((reason) => reason.code === 'commitment_attributes_missing')
                  ? <Link to="/cleanup/recurring" className="inline-flex w-fit items-center gap-1 font-medium underline-offset-2 hover:underline">정기 지급 정하기<ArrowRight className="size-3.5" aria-hidden="true" /></Link> : null}
                {data.pending_confirmation_count > 0 ? <p>주기와 금액을 확인할 정기 지급이 {data.pending_confirmation_count}개 있습니다.{' '}
                  <Link to="/cleanup/recurring?confirmation=pending" className="font-medium underline underline-offset-2">확인하기</Link></p> : null}
              </Notice>
            ) : null}
          </div>

          {SECTION_ORDER.map((section) => {
            const list = visible.filter((item) => item.section === section)
            // 거르지 않았는데 비어 있는 구역은 그 종류의 약정이 없는 것이다.
            if (list.length === 0 && filtered) return null
            const text = SECTION_TEXT[section]
            return (
              <Section key={section} title={text.title} help={text.help} action={section === 'loan' ? <LoanLegend items={list} /> : undefined}>
                {list.length === 0 ? <Panel><EmptyState message={endedCount > 0 && items.some((item) => item.section === section) ? '진행 중인 항목이 없습니다. 끝난 약정은 위에서 켤 수 있습니다.' : '기록된 항목이 없습니다.'} /></Panel>
                  : section === 'loan' ? <LoanList items={list} />
                    : section === 'fixed_term' ? <FixedList items={list} />
                      : <OpenList items={list} period={shownPeriod ?? list[0].observation.period} firstPeriod={response?.as_of.first_transaction_date?.slice(0, 7) ?? null} />}
              </Section>
            )
          })}
          {visible.length === 0 && filtered ? <Panel><EmptyState message="조건에 맞는 약정이 없습니다." /></Panel> : null}
        </PageBody>
      )}
    </>
  )
}
