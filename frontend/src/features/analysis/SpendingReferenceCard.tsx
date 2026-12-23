import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Link } from 'react-router-dom'
import { TitledCard as Card } from '../../components/ui/card'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { formatNetWon } from '../../ds/format'
import { useSpendingReference } from '../../hooks/useSpendingLimits'
import type { LimitComparison } from '../../types/spendingLimits'
import { categoryLabel } from '../spending-analysis/analysisModel'
import { loadErrorMessage } from './text'

function LimitComparisons({ comparisons }: { comparisons: LimitComparison[] }) {
  const configured = comparisons.filter((item) => item.limit_amount != null)
  const unset = comparisons.filter((item) => item.limit_amount == null)
  const settingsLink = '/settings/limits#spending-limits'
  const label = (item: LimitComparison) => item.target_kind === 'category' && item.target_value === ''
    ? categoryLabel(item.target_value) : item.target_label
  const key = (item: LimitComparison) => `${item.target_kind}:${item.target_value}`
  const actual = (item: LimitComparison) => <>실적 {item.actual_amount == null ? '자료 없음' : formatNetWon(item.actual_amount)}{item.one_off_amount != null ? <> · 그중 일회성 {formatNetWon(item.one_off_amount)}</> : null}</>
  return <div className="space-y-2 border-t border-ui-border pt-2">
    <div className="flex items-center gap-1"><h3 className="font-semibold text-text-primary">사람이 정한 월 한도와 실적</h3><InfoTooltip label="월 한도와 실적" content="완전한 마감월에만 비교합니다. 카테고리와 조정 가능성은 겹치는 보기이므로 서로 더하지 않습니다." /></div>
    {configured.length > 0 ? <ul aria-label="월 한도 대비" className="space-y-2">
      {configured.map((item) => <li key={key(item)} className="rounded-md border border-ui-border p-2">
        <p className="font-medium text-text-primary">{item.target_kind === 'category' ? '대분류' : '조정 가능성'} · {label(item)}</p>
        <p className="tnum text-text-secondary">{actual(item)} · 한도 {item.limit_amount == null ? '미설정' : formatNetWon(item.limit_amount)}</p>
        <p className="text-text-muted">{item.missing_reason_label ?? (item.difference_amount == null ? '비교 자료 없음' : item.difference_amount === 0 ? '한도와 같음' : `${formatNetWon(Math.abs(item.difference_amount))} ${item.difference_amount > 0 ? '초과' : '한도 미만'}`)}</p>
        {item.effective_from_period ? <p className="text-micro text-text-muted">적용 시작 {item.effective_from_period} · 이력 #{item.limit_revision_id}</p> : null}
      </li>)}
    </ul> : <div className="rounded-md bg-muted px-3 py-2">
      <p className="font-medium">아직 설정된 월 한도가 없습니다</p>
      <Link to={settingsLink} className="mt-1 inline-block text-transfer hover:underline">설정에서 한도 추가 →</Link>
    </div>}
    {unset.length > 0 && <details className="rounded-md border border-ui-border px-3 py-2">
      <summary className="cursor-pointer font-medium">한도 미설정 {unset.length}개 항목 보기</summary>
      <ul aria-label="한도 미설정 실적" className="mt-1 divide-y divide-ui-border">
        {unset.map((item) => <li key={key(item)} className="space-y-0.5 py-2">
          <p className="font-medium">{item.target_kind === 'category' ? '대분류' : '조정 가능성'} · {label(item)}</p>
          <p className="tnum text-text-secondary">{actual(item)}</p>
          {item.missing_reason_label && <p className="text-text-muted">{item.missing_reason_label}</p>}
        </li>)}
      </ul>
    </details>}
    {configured.length > 0 && <Link to={settingsLink} className="inline-block text-transfer hover:underline">설정에서 한도 입력·변경 이력 보기</Link>}
  </div>
}

/** T062 — reference amounts stay outside the flow table and actuals. */
export function SpendingReferenceCard({ period }: { period: string }) {
  const query = useSpendingReference(period)
  const data = query.data?.data
  return (
    <Card title="연간성 지출 참고 · 한도 대비" description="이 카드는 항상 총지급 기준입니다. 월 환산은 참고값이며 총지급이나 한도 대비 실적에 다시 더하지 않습니다.">
      {query.isLoading ? <ListSkeleton rows={4} /> : query.error || !data ? (
        <ErrorState message={loadErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <div className="space-y-3 text-caption">
          <p className="text-text-muted">{data.period} 기록 · 총지급 {data.total_outflow == null ? '자료 없음' : formatNetWon(data.total_outflow)}</p>
          <div>
            <div className="flex items-center gap-1"><h3 className="font-semibold text-text-primary">연간성 지출과 등록 연간 약정의 월 환산</h3><InfoTooltip label="연간성 지출 월 환산" content="완전한 12개월 중 순지출이 양수인 달이 1~2개인 분류 쌍과 사람이 등록한 연간 약정입니다. 중복 약정 지출을 뺀 순액을 12로 나눠 원 단위로 반올림합니다. 지출 합계에 포함하지 않는 참고값입니다." /></div>
            <p className="tnum text-micro text-text-muted">{data.window_start_period} ~ {data.window_end_period}</p>
            {data.annual_missing_reason_label ? <p className="mt-1 text-text-muted">{data.annual_missing_reason_label}</p> : data.annual_items.length === 0 ? (
              <p className="mt-1 text-text-muted">이 조건에 해당하는 지출이 없습니다.</p>
            ) : (
              <ul aria-label="연간성 지출 월 환산" className="mt-2 space-y-2">
                {data.annual_items.map((item) => <li key={JSON.stringify([item.source, item.category, item.category_minor, item.commitment_id])} className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 break-words">{item.category || '대분류 없음'} › {item.category_minor || '소분류 없음'}{item.source === 'registered_yearly_commitment' ? ` · 사람이 등록한 연간 약정 (${item.commitment_label || `#${item.commitment_id}`})` : ' · 관측 패턴'} · {item.active_months_in_window}개월 관측 ({item.observed_periods.join(', ')})</span>
                  <span className="tnum">12개월 {formatNetWon(item.window_amount)} → 월 {formatNetWon(item.monthly_equivalent)} (참고)</span>
                </li>)}
              </ul>
            )}
          </div>
          <LimitComparisons comparisons={data.comparisons} />
          <details className="text-text-muted"><summary className="cursor-pointer">계산 근거와 이력 규칙</summary><p className="mt-1">{query.data?.basis.scope}</p><p>{query.data?.basis.rules.annual_like}</p><p>{query.data?.basis.rules.annual_deduplication}</p><p>{query.data?.basis.rules.limit_history}</p></details>
        </div>
      )}
    </Card>
  )
}
