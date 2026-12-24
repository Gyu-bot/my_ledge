import { Link } from 'react-router-dom'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Badge } from '../../ds/Badge'
import { Gap, Panel, Section } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { EM_DASH, formatNetWon } from '../../ds/format'
import { useEmergencyFund } from '../../hooks/useNetWorth'
import type { EmergencyFundStatus } from '../../types/netWorth'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage, sharePct } from '../analysis/text'
import { baselineText, emergencyFundReasons, hasUndecidedExpenses } from './netWorthText'

const STATUS_LABEL: Record<Exclude<EmergencyFundStatus, 'complete'>, string> = {
  incomplete_classification: '미정 지출 있음',
  no_baseline: '개월 수 산정 보류',
  no_asset_snapshot: '자산 스냅샷 없음',
}
const MAX_CELLS = 24

function MonthCells({ months }: { months: number }) {
  const shown = Math.min(months, MAX_CELLS)
  const cells = Math.max(1, Math.ceil(shown - 0.05))
  return (
    <div aria-hidden="true" className="flex flex-wrap items-center gap-1">
      {Array.from({ length: cells }, (_, index) => {
        const fill = Math.max(0, Math.min(1, shown - index))
        return <i key={index} className="size-5 rounded-[4px]" style={{ background: fill >= 0.95 ? 'var(--ds-accent-fg)' : `linear-gradient(90deg, var(--ds-accent-fg) ${fill * 100}%, var(--ds-cell-rest) 0)` }} />
      })}
      {months > MAX_CELLS ? <span className="text-caption text-muted-foreground">…</span> : null}
    </div>
  )
}

/** 같은 현금성 자산을 무엇으로 나눴는지 이름에 적은 달 수 하나. 칸 하나가 한 달이다. */
function FundMonths({ label, months }: { label: string; months: number | null }) {
  return (
    <div role="group" aria-label={label} className="grid content-start gap-2">
      <p className="text-caption text-muted-foreground">{label}</p>
      <p className="tnum text-kpi font-medium">{months != null ? <>{months.toFixed(1)}<span className="text-section">개월치</span></> : '계산 보류'}</p>
      {months != null && months > 0 ? <MonthCells months={months} /> : null}
    </div>
  )
}

/** 비상금 개월 수 = 현금성 자산 ÷ 월 보호 지급 (Implentation-plan.md 3.3, /metrics/net-worth/emergency-fund) */
export function EmergencyFundCard() {
  const fund = useEmergencyFund()
  const data = fund.data
  const reasons = data ? emergencyFundReasons(data, data.contract.as_of.transaction_as_of) : []
  return (
    <Section title="현금으로 버틸 수 있는 달" className="grid-rows-[auto_1fr]"
      help="같은 현금성 자산을 한 달 보호 지급으로 나눈 값과, 일회성을 뺀 한 달 평소 지출로 나눈 값입니다.">
      <Panel className="grid content-start gap-4 p-4 md:p-5">
        {fund.isLoading ? <ListSkeleton rows={6} /> : fund.error || !data ? <ErrorState message={loadErrorMessage(fund.error)} onRetry={() => void fund.refetch()} /> : <>
          {data.status !== 'complete' ? <Badge variant="warn" className="w-fit">! {data.status === 'no_baseline' && data.ongoing_fund_months != null ? '보호 지급 기준만 보류' : STATUS_LABEL[data.status]}</Badge> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FundMonths label="꼭 나가는 돈으로 나누면" months={data.emergency_fund_months} />
            <FundMonths label="일회성을 뺀 평소 지출로 나누면" months={data.ongoing_fund_months} />
          </div>
          <dl className="tnum grid gap-2.5 text-label">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">현금성 자산<span className="block text-caption">{data.asset_snapshot_date ? `${formatDateKo(data.asset_snapshot_date)} 스냅샷` : '스냅샷 없음'}{(data.cash_like_name_rule_total ?? 0) > 0 ? `, 그중 이름으로 판단 ${formatNetWon(data.cash_like_name_rule_total ?? 0)}` : ''}</span></dt>
              <dd className="shrink-0 font-semibold">{data.cash_like_total != null ? formatNetWon(data.cash_like_total) : EM_DASH}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground"><span className="inline-flex items-center gap-0.5">한 달 보호 지급<InfoTooltip label="한 달 보호 지급" content={<>대출·할부를 포함해 조정 가능성이 ‘보호’인 지출입니다. {baselineText(data)}.</>} /></span></dt>
              <dd className="shrink-0 font-semibold">{data.monthly_protected_outflow != null ? formatNetWon(data.monthly_protected_outflow) : EM_DASH}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground"><span className="inline-flex items-center gap-0.5">한 달 평소 지출<InfoTooltip label="한 달 평소 지출" content={<>나간 돈 전체에서 일회성 지출을 뺀 값입니다. 보호 지급과 같은 달을 씁니다. {baselineText(data)}.</>} /></span></dt>
              <dd className="shrink-0 font-semibold">{data.monthly_ongoing_outflow != null ? formatNetWon(data.monthly_ongoing_outflow) : EM_DASH}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">조정 가능성을 정하지 않은 지출{hasUndecidedExpenses(data) ? <><Gap /><Link to="/cleanup/inbox" className="text-caption font-medium text-accent hover:underline">분류하기</Link></> : null}</dt>
              <dd className="shrink-0 font-semibold">{sharePct(data.adjustability_undecided_share)}</dd>
            </div>
          </dl>
          <p className="text-caption text-muted-foreground">기록으로 계산한 비율이며, 얼마가 적당한지에 대한 조언이 아닙니다.</p>
          {reasons.length > 0 ? <details className="text-caption text-muted-foreground">
            <summary className="cursor-pointer hover:text-foreground">근거와 한계 {reasons.length}가지</summary>
            <ul aria-label="비상금 개월 수의 근거와 한계" className="mt-2 list-inside list-disc space-y-0.5">
              {reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          </details> : null}
        </>}
      </Panel>
    </Section>
  )
}
