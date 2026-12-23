import { Link } from 'react-router-dom'
import { SlidersHorizontal } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { categoryIcon } from '../../ds/categoryIcon'
import { CELL_CLASS } from '../../ds/cells'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { formatNetWon } from '../../ds/format'
import { CellTips, ItemTitle, Panel, Section } from '../../ds/layout'
import { useSpendingReference } from '../../hooks/useSpendingLimits'
import type { LimitComparison, SpendingReference } from '../../types/spendingLimits'
import { cn } from '../../lib/utils'
import { categoryLabel } from '../spending-analysis/analysisModel'
import { formatPeriodKo, lastMonths } from './periods'
import { loadErrorMessage } from './text'

const RARE_GRID = 'md:grid-cols-[minmax(0,1.3fr)_minmax(204px,1fr)_96px_84px]'
const SETTINGS_LINK = '/settings/limits#spending-limits'

function RareSpending({ data }: { data: SpendingReference['data'] }) {
  if (data.annual_missing_reason_label) return <Panel className="p-5 text-label text-muted-foreground">{data.annual_missing_reason_label}</Panel>
  if (data.annual_items.length === 0 || !data.window_end_period) return <Panel className="p-5 text-label text-muted-foreground">이 조건에 해당하는 지출이 없습니다.</Panel>
  const months = lastMonths(data.window_end_period, 12)
  return (
    <Panel>
      <div aria-hidden="true" className={cn('hidden gap-x-4 border-b border-ui-border bg-muted/50 px-4 py-2 text-caption text-muted-foreground md:grid', RARE_GRID)}>
        <span>항목</span>
        <span className="tnum grid grid-cols-12 gap-[3px] text-center text-micro">{months.map((month) => <span key={month} className="whitespace-nowrap">{Number(month.slice(5))}</span>)}</span>
        <span className="text-right">12개월 합계</span><span className="text-right">한 달로 나누면</span>
      </div>
      <ul aria-label="연간성 지출 월 환산">
        {data.annual_items.map((item) => {
          const registered = item.source === 'registered_yearly_commitment'
          const title = registered ? item.commitment_label || `등록 약정 #${item.commitment_id}` : item.category_minor || item.category || '대분류 없음'
          const category = item.category || '대분류 없음'
          const path = title === category ? '소분류 없음' : `${category} › ${item.category_minor || '소분류 없음'}`
          return (
            <li key={JSON.stringify([item.source, item.category, item.category_minor, item.commitment_id])} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 border-t border-ui-border px-4 py-3 first:border-t-0', RARE_GRID)}>
              <ItemTitle icon={categoryIcon(`${item.category} ${item.category_minor ?? ''}`)} title={title} sub={`${path} · ${registered ? '사람이 등록한 연간 약정' : '거래 기록'}`} />
              <CellTips className="col-span-2 row-start-2 md:col-span-1 md:row-start-auto">
                <div role="img" aria-label={`${item.active_months_in_window}개월 관측 (${item.observed_periods.join(', ')})`} className="grid grid-cols-12 gap-[3px]">
                  {months.map((month) => {
                    const seen = item.observed_periods.includes(month)
                    return <i key={month} data-tip={`${formatPeriodKo(month)} · ${seen ? '나간 달' : '지출 없음'}`} className={cn('h-4 rounded-[3px]', CELL_CLASS[seen ? 'on' : 'empty'])} />
                  })}
                </div>
              </CellTips>
              <p className="tnum col-start-2 row-start-1 text-right text-label font-semibold md:col-start-auto md:row-start-auto"><span className="sr-only">12개월 합계 </span>{formatNetWon(item.window_amount)}</p>
              <p className="tnum col-span-2 text-right text-caption text-muted-foreground md:col-span-1 md:text-label"><span className="md:sr-only">한 달로 나누면 </span>{formatNetWon(item.monthly_equivalent)}</p>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

function limitName(item: LimitComparison) {
  const name = item.target_kind === 'category' && item.target_value === '' ? categoryLabel(item.target_value) : item.target_label
  return `${item.target_kind === 'category' ? '대분류' : '조정 가능성'} · ${name}`
}
const limitKey = (item: LimitComparison) => `${item.target_kind}:${item.target_value}`
function actualText(item: LimitComparison) {
  return `실적 ${item.actual_amount == null ? '자료 없음' : formatNetWon(item.actual_amount)}${item.one_off_amount != null ? ` · 그중 일회성 ${formatNetWon(item.one_off_amount)}` : ''}`
}

function LimitRow({ item }: { item: LimitComparison }) {
  const limit = item.limit_amount ?? 0
  const actual = item.actual_amount
  const scale = Math.max(limit, actual ?? 0, 1) * 1.12
  const difference = item.difference_amount
  const over = difference != null && difference > 0
  const Icon = item.target_kind === 'category' ? categoryIcon(item.target_label) : SlidersHorizontal
  return (
    <li className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="flex min-w-0 items-center gap-2 text-label font-medium"><Icon className="size-4 shrink-0" strokeWidth={1.7} aria-hidden="true" />{limitName(item)}</p>
        <Badge variant={over ? 'warn' : 'neutral'}>{item.missing_reason_label ?? (difference == null ? '비교 자료 없음' : difference === 0 ? '한도와 같음' : over ? `! ${formatNetWon(difference)} 초과` : `${formatNetWon(-difference)} 남기고 한도 미만`)}</Badge>
      </div>
      {actual != null ? (
        <div aria-hidden="true" className="relative h-3 rounded-full bg-muted">
          <i className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${Math.max(actual, 0) / scale * 100}%` }} />
          <b className="absolute -inset-y-1 w-0.5 rounded-full bg-foreground" style={{ left: `${limit / scale * 100}%` }} />
        </div>
      ) : null}
      <div className="tnum flex flex-wrap justify-between gap-x-3 text-caption text-muted-foreground"><span>{actualText(item)}</span><span>한도 {formatNetWon(limit)}</span></div>
      {item.effective_from_period ? <p className="text-micro text-muted-foreground">적용 시작 {item.effective_from_period} · 이력 #{item.limit_revision_id}</p> : null}
    </li>
  )
}

function LimitBars({ comparisons }: { comparisons: LimitComparison[] }) {
  const configured = comparisons.filter((item) => item.limit_amount != null)
  const unset = comparisons.filter((item) => item.limit_amount == null)
  return (
    <Panel className="grid gap-5 p-4 md:p-5">
      {configured.length > 0 ? <ul aria-label="월 한도 대비" className="grid gap-5">{configured.map((item) => <LimitRow key={limitKey(item)} item={item} />)}</ul> : (
        <div className="text-label">
          <p className="font-medium">아직 설정된 월 한도가 없습니다</p>
          <Link to={SETTINGS_LINK} className="mt-1 inline-block font-medium text-accent hover:underline">설정에서 한도 추가</Link>
        </div>
      )}
      {unset.length > 0 ? (
        <details className="border-t border-ui-border pt-3">
          <summary className="cursor-pointer text-label font-medium">한도 미설정 {unset.length}개 항목 보기</summary>
          <ul aria-label="한도 미설정 실적" className="mt-2 divide-y divide-ui-border text-caption">
            {unset.map((item) => (
              <li key={limitKey(item)} className="tnum py-2">
                <p className="text-label font-medium">{limitName(item)}</p>
                <p className="text-muted-foreground">{actualText(item)}</p>
                {item.missing_reason_label ? <p className="text-muted-foreground">{item.missing_reason_label}</p> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Panel>
  )
}

/** 드물게 나가는 지출과 월 한도 — 이미 지출에 든 돈을 다시 보는 참고 (T062). 합계에 더하지 않는다. */
export function SpendingReferenceCard({ period }: { period: string }) {
  const query = useSpendingReference(period)
  const data = query.data?.data
  if (query.isLoading) return <Panel className="p-5"><ListSkeleton rows={4} /></Panel>
  if (query.error || !data) return <Panel className="p-5"><ErrorState message={`드물게 나가는 지출과 한도: ${loadErrorMessage(query.error)}`} onRetry={() => void query.refetch()} /></Panel>
  const rules = query.data?.basis.rules
  return (
    <div className="grid min-w-0 gap-7 md:gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-4 [&>*]:min-w-0">
      <Section title="드물게 나가는 지출" className="content-start"
        description="1년에 한두 달만 나간 돈입니다. 위 지출에 이미 들어 있습니다."
        help="완전한 12개월 중 순지출이 양수인 달이 1~2개인 분류 쌍과 사람이 등록한 연간 약정입니다. 중복 약정 지출을 뺀 순액을 12로 나눠 원 단위로 반올림합니다. 지출 합계에 포함하지 않는 참고값이며, 총지급이나 한도 대비 실적에 다시 더하지 않습니다.">
        <RareSpending data={data} />
        <details className="text-caption text-muted-foreground"><summary className="cursor-pointer">계산 근거와 이력 규칙</summary>
          {data.window_start_period ? <p className="tnum mt-1">본 기간 {data.window_start_period} ~ {data.window_end_period}</p> : null}
          <p className="mt-1">{query.data?.basis.scope}</p><p>{rules?.annual_like}</p><p>{rules?.annual_deduplication}</p><p>{rules?.limit_history}</p>
        </details>
      </Section>
      <Section title={`${Number(period.slice(5))}월 한도`} className="content-start"
        description={<span className="tnum">직접 정한 한도와 비교합니다. 나간 돈 {data.total_outflow == null ? '자료 없음' : formatNetWon(data.total_outflow)}</span>}
        help="완전한 마감월에만 비교합니다. 카테고리와 조정 가능성은 겹치는 보기이므로 서로 더하지 않습니다."
        action={<Link to={SETTINGS_LINK} className="text-label font-medium text-accent hover:underline">한도 바꾸기</Link>}>
        <LimitBars comparisons={data.comparisons} />
      </Section>
    </div>
  )
}
