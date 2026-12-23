import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Badge } from '../../ds/Badge'
import { Gap, Notice } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { formatNetWon, formatSignedWon, formatWon, formatWonCompact } from '../../ds/format'
import { useProjectionAccuracy } from '../../hooks/useMetrics'
import type { ExpenseProjectionComponent, MonthlyProjection, ProjectionConfidence } from '../../types/incomeProjection'
import type { ProjectionAccuracy, ProjectionAccuracyBandKey } from '../../types/metrics'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage, withoutCodeNames } from '../analysis/text'
import { leftOutName, leftOutSizeText } from './leftOut'

const CONFIDENCE_LABELS: Record<ProjectionConfidence, string> = {
  high: '높음',
  medium: '보통',
  low: '낮음',
  unavailable: '낼 수 없음',
}
const COMPONENT_LABELS: Record<ExpenseProjectionComponent['kind'], string> = {
  loan: '대출 원리금',
  installment: '할부 회차',
  recurring: '정기 지급',
  variable: '그 밖의 지출 (보호·조정 가능·미정)',
}
const INCOME_STATUS_LABELS = {
  expected: '들어올 예정',
  received: '들어옴',
  partial: '일부 들어옴',
  late: '예정일 지남',
  stopped: '중단',
  uncertain: '확인 필요',
} as const
const AS_OF_BASIS_LABELS = {
  transaction_as_of: '거래 기준일',
  requested_date: '요청한 날짜',
  today_no_data: '자료가 없어 오늘 날짜',
} as const
const BAND_LABELS: Record<ProjectionAccuracyBandKey, string> = {
  day_01_10: '1–10일 기준',
  day_11_20: '11–20일 기준',
  day_21_31: '21일 이후 기준',
}

const CONFIDENCE_HELP = '가정이 기록으로 얼마나 뒷받침되는지를 나타내며, 판단이나 권고가 아닙니다. 실제 정확도는 지난 마감월 오차에서 확인하세요.'

function maybeWon(value: number | null | undefined): string {
  return value == null ? '추정 못 함' : formatWon(value)
}

function AccuracySection() {
  const accuracy = useProjectionAccuracy()
  if (accuracy.isLoading) return <ListSkeleton rows={3} />
  if (accuracy.error || !accuracy.data) {
    return <ErrorState message={`지난 오차: ${loadErrorMessage(accuracy.error)}`} onRetry={() => void accuracy.refetch()} />
  }
  const data = accuracy.data
  if (data.bands.length === 0 || data.evaluated_periods.length === 0) {
    return <p className="text-caption text-text-muted">되짚어 볼 지난 마감월이 아직 없습니다.</p>
  }
  return (
    <div className="space-y-2 text-caption">
      <div className="flex flex-wrap items-center gap-x-2 text-text-muted">
        <span>마감월 {data.evaluated_periods.join(', ')}<Gap />기준 {data.as_of_days.join('·')}일</span>
        <InfoTooltip label="지난 마감월로 되짚은 오차" content={<div className="space-y-1">
          <p>같은 기준일로 추정을 되짚어 실제 그 달 남은 돈과 비교합니다. +는 추정이 실제보다 컸다는 뜻, −는 작았다는 뜻입니다.</p>
          <p>{withoutCodeNames(data.definition)}</p>
          {data.limitations.map((item) => <p key={item}>{item}</p>)}
        </div>} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[18rem] text-left" aria-label="지난 마감월 되짚기 오차">
          <thead className="text-caption text-text-muted">
            <tr>
              <th className="py-1 pr-2 font-medium">기준일</th>
              <th className="py-1 pr-2 font-medium">오차 중앙값</th>
              <th className="py-1 pr-2 font-medium">수입 대비</th>
              <th className="py-1 font-medium">비교 횟수</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-border-subtle text-text-secondary">
            {data.bands.map((band) => {
              const current = band.band === data.current_band
              return (
                <tr key={band.band} className={current ? 'bg-bg-selected' : undefined}>
                  <th className="py-1.5 pr-2 font-normal">
                    {BAND_LABELS[band.band]}
                    {current ? <Badge className="ml-1">지금 구간</Badge> : null}
                  </th>
                  <td className="py-1.5 pr-2">{band.net_median_signed_error == null ? '—' : formatSignedWon(band.net_median_signed_error)}</td>
                  <td className="py-1.5 pr-2">{band.net_median_signed_error_pct_of_income == null ? '—' : `${band.net_median_signed_error_pct_of_income > 0 ? '+' : ''}${band.net_median_signed_error_pct_of_income.toFixed(1)}%`}</td>
                  <td className="py-1.5">
                    {band.evaluated_points}회{band.withheld_points > 0 ? `, 보류 ${band.withheld_points}회` : ''}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Line({ label, value, estimate, strong }: { label: ReactNode; value: string; estimate?: boolean; strong?: boolean }) {
  return (
    <div className={strong ? 'flex items-baseline justify-between gap-3 font-semibold' : 'flex items-baseline justify-between gap-3'}>
      <dt className="flex min-w-0 flex-wrap items-center gap-1.5">{estimate ? <Badge variant="estimate">추정</Badge> : null}{label}</dt>
      <dd className="tnum shrink-0">{value}</dd>
    </div>
  )
}

function More({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group border-t border-ui-border pt-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-label font-medium [&::-webkit-details-marker]:hidden">{summary}<ChevronDown aria-hidden="true" className="size-4 text-muted-foreground transition-transform duration-fast group-open:rotate-180" /></summary>
      <div className="mt-3 space-y-3 text-caption text-text-secondary">{children}</div>
    </details>
  )
}

/** 지금 날짜와 같은 구간에서 되짚은 오차 크기 (방향 없는 중앙값) */
function currentError(accuracy: ProjectionAccuracy | undefined): number | null {
  return accuracy?.bands.find((band) => band.band === accuracy.current_band)?.net_median_absolute_error ?? null
}

/**
 * 진행월의 월말 순현금흐름 전망 — 유일한 전망(Implentation-plan.md 2.6).
 * 관측 부분과 남은 기간의 가정을 줄마다 나눠 보이고, 근거는 접어 둔다.
 */
export function ForecastBreakdown({ projection }: { projection: MonthlyProjection }) {
  const accuracy = useProjectionAccuracy()
  const withheld = projection.projected_month_end_net == null
  const complete = projection.completeness?.full_projection_available === true
  const leftOut = projection.completeness?.left_out ?? []
  const adjustability = projection.remaining_expense_adjustability
  const asOfBasis = projection.as_of_basis ? AS_OF_BASIS_LABELS[projection.as_of_basis] : null
  const error = currentError(accuracy.data)
  const oneOff = projection.observed_one_off_net_expense ?? 0

  return (
    <div className="grid gap-3.5">
      <h3 className="text-section">월말 추정은 이렇게 냅니다</h3>
      <section aria-label="추정에 쓴 기록" className="text-label">
        <dl><Line label={`${formatDateKo(projection.as_of_date).slice(6)}까지 기록`} value={formatSignedWon(projection.observed_net_cashflow)} /></dl>
      </section>
      <section aria-label="남은 기간 추정" className="text-label">
        <dl className="grid gap-2">
          <Line estimate label="아직 안 들어온 정기 수입" value={`+${formatWon(projection.expected_remaining_income)}`} />
          {projection.expense_components.map((component) => (
            <Line key={component.kind} estimate label={`아직 안 나간 ${component.kind === 'variable' ? '그 밖의 지출' : COMPONENT_LABELS[component.kind]}`} value={component.expected_remaining == null ? '추정 못 함' : `-${formatWon(component.expected_remaining)}`} />
          ))}
        </dl>
      </section>
      <section aria-label="월말 추정 값" className="grid gap-2 border-t border-ui-border pt-3 text-label">
        <div className="flex items-baseline justify-between gap-3 font-semibold">
          <span>{complete || withheld ? '월말 추정' : '반영 가능한 항목의 부분 합계'}</span>
          <span className="tnum text-estimate">{withheld ? '추정 보류' : formatSignedWon(projection.projected_month_end_net ?? 0)}</span>
        </div>
        {withheld ? (
          <p className="text-caption text-warn">남은 지출 일부를 추정하지 못해 월말 값을 내지 않습니다. 추정한 항목만 반영하면 {formatSignedWon(projection.net_after_known_remaining_expense)}이지만, 이것은 월말 추정이 아닙니다.</p>
        ) : null}
        {oneOff !== 0 ? (
          <div className="tnum flex flex-wrap items-center justify-between gap-2 text-caption text-text-secondary">
            <span className="flex items-center gap-1">일회성 {formatNetWon(oneOff)} 제외 시<InfoTooltip label="일회성 제외 값" content="이번 달에 기록된 지출 중 일회성 이벤트로 묶은 지출(환불 차감)만 뺀 값입니다. 남은 기간 가정에는 원래 일회성이 없습니다." /></span>
            <span className="font-semibold text-foreground">{withheld ? `${formatSignedWon(projection.net_after_known_remaining_expense_excluding_one_off ?? 0)} (추정한 항목만)` : formatSignedWon(projection.projected_month_end_net_excluding_one_off ?? 0)}</span>
          </div>
        ) : null}
        {!withheld && error != null ? <p className="text-caption text-muted-foreground">지난 마감월을 비슷한 날짜에서 되짚으면 실제와 {formatWonCompact(error)} 안팎 차이가 났습니다.</p> : null}
        {projection.missing_reasons.length > 0 ? (
          <div className="text-caption text-warn">
            <p className="font-medium">{withheld ? '보류 이유' : '추정에서 빠진 것'}</p>
            <ul className="list-inside list-disc">{projection.missing_reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
          </div>
        ) : null}
      </section>
      {complete ? null : (
        <Notice className="text-caption"><strong className="font-semibold">! 전체 추정 아님</strong>{leftOut.length > 0 ? <p>넣지 못한 것 {leftOut.length}개: {leftOut.map(leftOutName).join(', ')}</p> : null}</Notice>
      )}

      <More summary="계산에 넣은 것과 뺀 것">
        <section aria-label="추정에 포함된 범위" className="space-y-1.5">
          <div className="flex items-center gap-1"><p>추정 기준일: {formatDateKo(projection.as_of_date)}</p><InfoTooltip label="기록 기준일" content={asOfBasis ? `기준일은 ${asOfBasis}로 정했습니다.` : undefined} /></div>
          <p>금액 범위: {projection.completeness?.amount_scope === 'all_known_components' ? '알려진 모든 구성 요소' : projection.completeness?.amount_scope === 'known_components' ? '반영 가능한 구성 요소만의 부분 합계' : '추정 금액 없음'}</p>
          {leftOut.length > 0 ? <ul className="list-inside list-disc space-y-1">
            {leftOut.map((item, index) => {
              const size = leftOutSizeText(item)
              return (
                <li key={`${item.component}-${item.key ?? index}`}>
                  {leftOutName(item)}: {item.reason}
                  {size ? <span className="tnum font-medium"> ({size})</span> : null}
                  {item.approx_amount_basis ? <InfoTooltip label={`${leftOutName(item)} 크기 근거`} content={item.approx_amount_basis} /> : null}
                </li>
              )
            })}
          </ul> : null}
        </section>
        <dl className="tnum space-y-1">
          <Line label="들어온 수입" value={`+${formatWon(projection.observed_income)}`} />
          <Line label="나간 순지출" value={`-${formatWon(projection.observed_net_expense)}`} />
          <Line label={`남은 기간 (${projection.remaining_period_start ? `${formatDateKo(projection.remaining_period_start)}부터 월말까지` : '없음'}) 지출 가정 합계`} value={projection.expected_remaining_expense == null ? '추정 못 함' : `-${formatWon(projection.expected_remaining_expense)}`} />
        </dl>
        {adjustability ? (
          <div className="tnum flex flex-wrap items-center gap-x-1">
            <span>남은 지출 가정 중 조정 가능성 미정 {adjustability.undecided_share_pct == null ? '—' : `${adjustability.undecided_share_pct.toFixed(1)}%`}
              {' '}(보호 {formatWon(adjustability.protected_amount)}<Gap />조정 가능 {formatWon(adjustability.adjustable_amount)}<Gap />미정 {formatWon(adjustability.undecided_amount)})</span>
            <InfoTooltip label="남은 지출 조정 가능성" content={withoutCodeNames(adjustability.basis)} />
          </div>
        ) : null}
      </More>
      <More summary="가정의 근거">
        <div className="space-y-2.5">
          <div>
            <p className="font-medium text-text-secondary">정기 수입</p>
            {projection.income_sources.length === 0 ? (
              <p>들어올 정기 수입으로 잡은 입금처가 없습니다.</p>
            ) : (
              <ul className="list-inside list-disc">
                {projection.income_sources.map((source) => (
                  <li key={source.source_key}>
                    {source.merchant}<Gap />{INCOME_STATUS_LABELS[source.status]}<Gap />남은 {formatWon(source.remaining_amount)}
                    {source.expected_date ? `, 예정일 ${source.expected_date}` : ''}<Gap />{source.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {projection.expense_components.map((component) => (
            <div key={component.kind}>
              <div className="flex flex-wrap items-center gap-x-1">
                <span className="font-medium text-text-secondary">{COMPONENT_LABELS[component.kind]}<Gap />{maybeWon(component.expected_remaining)}</span>
                <InfoTooltip label={COMPONENT_LABELS[component.kind]} content={withoutCodeNames(component.basis)} />
              </div>
              {component.missing_reasons.length > 0 ? <p className="text-warn">{component.missing_reasons.join(', ')}</p> : null}
              {(component.link_unconfirmed_count ?? 0) > 0 ? (
                <div className="flex flex-wrap items-center gap-x-1">
                  <span>연결 미확인 결제 {component.link_unconfirmed_count}건<Gap />{formatWon(component.link_unconfirmed_amount ?? 0)} 제외</span>
                  <InfoTooltip label="연결 미확인 결제" content="이미 나간 것으로 보고 추정에 다시 더하지 않았습니다." />
                </div>
              ) : null}
              {(component.not_in_expense_commitments ?? []).map((item) => (
                <p key={item.name}>더하지 않은 대출: {item.name} — {item.reason}</p>
              ))}
              {(component.annual_items ?? []).map((item) => (
                <div key={item.category} className="flex flex-wrap items-center gap-x-1">
                  <span>연간성 지출: {item.category} 남은 {formatWon(item.expected_remaining)}</span>
                  <InfoTooltip label={item.category} content={item.basis} />
                </div>
              ))}
            </div>
          ))}
          <p>가정에 쓴 달: {projection.included_periods.join(', ') || '없음'}{projection.excluded_periods.length > 0 ? `, 뺀 달: ${projection.excluded_periods.join(', ')}` : ''}</p>
        </div>
      </More>
      <More summary="지난 마감월로 되짚은 오차"><section aria-label="지난 오차"><AccuracySection /></section></More>
      {projection.warnings.length + projection.limitations.length > 0 ? (
        <More summary={projection.warnings.length > 0 ? `확인할 점 ${projection.warnings.length}건과 한계` : '추정의 한계'}>
          <div className="flex items-center gap-1"><span>신뢰도 표시: {CONFIDENCE_LABELS[projection.confidence]}</span><InfoTooltip label="추정 신뢰도" content={CONFIDENCE_HELP} /></div>
          <ul className="list-inside list-disc space-y-1">
            {projection.warnings.map((warning) => <li key={warning} className="text-warn">{warning}</li>)}
            {projection.limitations.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </More>
      ) : <div className="flex items-center gap-1 text-caption text-muted-foreground"><span>신뢰도 표시: {CONFIDENCE_LABELS[projection.confidence]}</span><InfoTooltip label="추정 신뢰도" content={CONFIDENCE_HELP} /></div>}
    </div>
  )
}
