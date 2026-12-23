import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../ds/Badge'
import { EmptyState } from '../../ds/States'
import { Gap, Notice, Panel, Section } from '../../ds/layout'
import { formatNetWon } from '../../ds/format'
import type { MonthlyProjection } from '../../types/incomeProjection'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { leftOutName, leftOutSizeText } from '../monthclose/leftOut'

const CONFIDENCE = { high: '높음', medium: '보통', low: '낮음', unavailable: '낼 수 없음' } as const
const months = (periods: string[]) => periods.map(formatPeriodKo).join(', ') || '없음'

function Cell({ label, value, note, estimate, badge }: { label: string; value: string; note: string; estimate?: boolean; badge?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">{label}{badge}</p>
      <p className={estimate ? 'tnum text-title font-medium text-estimate' : 'tnum text-title font-medium'}>{value}</p>
      <p className="tnum text-caption text-muted-foreground">{note}</p>
    </div>
  )
}

/** 월말 전망은 관측값과 섞지 않고, 무엇이 빠졌는지까지 같은 구역에서 보인다. */
export function ReferenceProjection({ projection }: { projection: MonthlyProjection | undefined }) {
  if (!projection) return <Section level={3} title="월말 추정"><Panel className="p-5"><EmptyState message="월말 추정에 쓸 자료가 없습니다" /></Panel></Section>
  const net = projection.projected_month_end_net
  const full = projection.completeness?.full_projection_available ?? false
  const leftOut = projection.completeness?.left_out ?? []
  const oneOff = projection.observed_one_off_net_expense ?? 0
  const withoutOneOff = net == null ? projection.net_after_known_remaining_expense_excluding_one_off : projection.projected_month_end_net_excluding_one_off
  return (
    <Section level={3} title="월말 추정" description={`기록한 값과 따로 줍니다. ${formatPeriodKo(projection.period)}, 기준일 ${formatDateKo(projection.as_of_date)}`}
      action={<Link to="/" className="text-label text-accent hover:underline">홈에서 근거 보기</Link>}>
      <Panel>
        <div className="grid gap-4 px-4 py-[18px] sm:grid-cols-2 md:px-[18px] xl:grid-cols-4">
          <Cell label="예상 수입" estimate badge={<Badge variant="estimate">추정</Badge>} value={formatNetWon(projection.projected_month_income)}
            note={`기록 ${formatNetWon(projection.observed_income)} + 남은 예상 ${formatNetWon(projection.expected_remaining_income)}`} />
          <Cell label="예상 순지출" estimate={projection.projected_month_expense != null} badge={projection.projected_month_expense == null ? null : <Badge variant="estimate">추정</Badge>}
            value={projection.projected_month_expense == null ? '낼 수 없음' : formatNetWon(projection.projected_month_expense)}
            note={`기록 ${formatNetWon(projection.observed_net_expense)} + 남은 예상 ${projection.expected_remaining_expense == null ? '미확정' : formatNetWon(projection.expected_remaining_expense)}`} />
          <Cell label={full ? '월말 추정 순현금흐름' : '반영 가능한 항목의 부분 합계'} estimate={net != null} badge={net == null ? <Badge variant="warn">! 입력 부족</Badge> : <Badge variant="estimate">추정</Badge>}
            value={net == null ? '낼 수 없음' : formatNetWon(net)} note="지금 계좌 잔액과 다른 값" />
          <Cell label="신뢰도 표시" value={CONFIDENCE[projection.confidence]} note={`거래 기록 ${formatDateKo(projection.observed_through)}까지`} />
        </div>
        <div className="grid gap-2 border-t border-ui-border bg-bg-side px-4 py-3 text-caption text-muted-foreground md:px-[18px]">
          <p>{full ? '알려진 항목을 모두 반영했습니다.' : '전체 추정 아님. 반영할 수 있는 항목만 더했습니다.'}</p>
          {net == null ? <p className="tnum text-warn">추정할 수 있는 남은 지출 {formatNetWon(projection.known_expected_remaining_expense)}, 그것만 뺀 차액 {formatNetWon(projection.net_after_known_remaining_expense)}. 월말 추정이 아닙니다.</p> : null}
          {leftOut.length ? <Notice><p className="font-medium">빠진 항목 {leftOut.length}개</p><ul className="list-inside list-disc">{leftOut.map((item, index) => {
            const size = leftOutSizeText(item)
            return <li key={`${item.component}-${index}`}>{leftOutName(item)}: {item.reason}{size ? ` (${size})` : ''}</li>
          })}</ul></Notice> : null}
          {oneOff !== 0 && withoutOneOff != null ? <p className="tnum">일회성 지출 {formatNetWon(oneOff)}을 빼면 {formatNetWon(withoutOneOff)}{net == null ? ' (추정한 항목만)' : ''}</p> : null}
          <p>계산에 쓴 달 {months(projection.included_periods)}<Gap />뺀 달 {months(projection.excluded_periods)}<Gap />자료가 없는 달 {months(projection.coverage.missing_periods)}<Gap />최근 가져온 날 {formatDateKo(projection.coverage.latest_upload_date)}</p>
          {projection.missing_reasons.length ? <p className="text-warn">! {projection.missing_reasons.join(', ')}</p> : null}
          {projection.warnings.length ? <details><summary className="cursor-pointer text-warn">확인할 점 {projection.warnings.length}건</summary><ul className="mt-1 list-inside list-disc">{projection.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></details> : null}
          {projection.limitations.length ? <p>{projection.limitations.join(', ')}</p> : null}
        </div>
      </Panel>
    </Section>
  )
}
