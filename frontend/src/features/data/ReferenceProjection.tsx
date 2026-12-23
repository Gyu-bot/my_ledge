import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../ds/Badge'
import { EmptyState } from '../../ds/States'
import { Panel, Section } from '../../ds/layout'
import { formatNetWon } from '../../ds/format'
import type { MonthlyProjection } from '../../types/incomeProjection'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { leftOutName, leftOutSizeText } from '../monthclose/leftOut'

const CONFIDENCE = { high: '높음', medium: '보통', low: '낮음', unavailable: '낼 수 없음' } as const
const months = (periods: string[]) => periods.map(formatPeriodKo).join(', ') || '없음'

function Cell({ label, value, note, estimate, badge }: { label: string; value: string; note?: string; estimate?: boolean; badge?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">{label}{badge}</p>
      <p className={estimate ? 'tnum text-title font-medium text-estimate' : 'tnum text-title font-medium'}>{value}</p>
      {note ? <p className="tnum text-caption text-muted-foreground">{note}</p> : null}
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
    <Section level={3} title="월말 추정" description={`${formatPeriodKo(projection.period)}, ${formatDateKo(projection.observed_through)}까지의 기록`}
      help={[`계산에 쓴 달 ${months(projection.included_periods)}.`, `뺀 달 ${months(projection.excluded_periods)}.`, `자료가 없는 달 ${months(projection.coverage.missing_periods)}.`, ...projection.limitations].join(' ')}
      action={<Link to="/" className="text-label text-accent hover:underline">계산 근거 보기</Link>}>
      <Panel>
        <div className="grid gap-4 px-4 py-[18px] sm:grid-cols-2 md:px-[18px] xl:grid-cols-4">
          <Cell label="예상 수입" estimate badge={<Badge variant="estimate">추정</Badge>} value={formatNetWon(projection.projected_month_income)}
            note={`기록 ${formatNetWon(projection.observed_income)} + 남은 예상 ${formatNetWon(projection.expected_remaining_income)}`} />
          <Cell label="예상 순지출" estimate={projection.projected_month_expense != null} badge={projection.projected_month_expense == null ? null : <Badge variant="estimate">추정</Badge>}
            value={projection.projected_month_expense == null ? '낼 수 없음' : formatNetWon(projection.projected_month_expense)}
            note={`기록 ${formatNetWon(projection.observed_net_expense)} + 남은 예상 ${projection.expected_remaining_expense == null ? '미확정' : formatNetWon(projection.expected_remaining_expense)}`} />
          <Cell label={full ? '월말 추정 순현금흐름' : '추정한 항목만의 합계'} estimate={net != null} badge={net == null ? <Badge variant="warn">! 입력 부족</Badge> : <Badge variant="estimate">추정</Badge>}
            value={net == null ? '낼 수 없음' : formatNetWon(net)} />
          <Cell label="신뢰도" value={CONFIDENCE[projection.confidence]} />
        </div>
        <div className="grid gap-2 px-4 pb-4 text-caption text-muted-foreground empty:hidden md:px-[18px]">
          {net == null ? <p className="tnum text-warn">추정할 수 있는 남은 지출 {formatNetWon(projection.known_expected_remaining_expense)}, 그것만 뺀 차액 {formatNetWon(projection.net_after_known_remaining_expense)}. 월말 추정이 아닙니다.</p> : null}
          {leftOut.length ? <details><summary className="cursor-pointer text-warn">! 추정하지 못한 것: {leftOut.map(leftOutName).join(', ')}</summary><ul className="mt-1 list-inside list-disc">{leftOut.map((item, index) => {
            const size = leftOutSizeText(item)
            return <li key={`${item.component}-${index}`}>{leftOutName(item)}: {item.reason}{size ? ` (${size})` : ''}</li>
          })}</ul></details> : null}
          {oneOff !== 0 && withoutOneOff != null ? <p className="tnum">일회성 지출 {formatNetWon(oneOff)}을 빼면 {formatNetWon(withoutOneOff)}{net == null ? ' (추정한 항목만)' : ''}</p> : null}
          {projection.missing_reasons.length ? <p className="text-warn">! {projection.missing_reasons.join(', ')}</p> : null}
          {projection.warnings.length ? <details><summary className="cursor-pointer text-warn">확인할 점 {projection.warnings.length}건</summary><ul className="mt-1 list-inside list-disc">{projection.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></details> : null}
        </div>
      </Panel>
    </Section>
  )
}
