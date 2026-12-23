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
        return <i key={index} className="h-7 w-7 rounded-[5px]" style={{ background: fill >= 0.95 ? 'var(--ds-accent-fg)' : `linear-gradient(90deg, var(--ds-accent-fg) ${fill * 100}%, var(--ds-cell-rest) 0)` }} />
      })}
      {months > MAX_CELLS ? <span className="text-caption text-muted-foreground">…</span> : null}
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
      description="지금 현금성 자산이 줄이기 어려운 지출 몇 달치인지 나눈 값입니다."
      help="비상금 개월 수 = 현금성 자산 ÷ 월 보호 지급. 기록된 값으로 계산한 비율이며, 얼마가 적당한지에 대한 조언이 아닙니다.">
      <Panel className="grid content-start gap-4 p-4 md:p-5">
        {fund.isLoading ? <ListSkeleton rows={6} /> : fund.error || !data ? <ErrorState message={loadErrorMessage(fund.error)} onRetry={() => void fund.refetch()} /> : <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <p className="tnum text-kpi font-medium">{data.emergency_fund_months != null ? <>{data.emergency_fund_months.toFixed(1)}<span className="text-section">개월치</span></> : '계산 보류'}</p>
            {data.status !== 'complete' ? <Badge variant="warn">! {STATUS_LABEL[data.status]}</Badge> : null}
          </div>
          {data.emergency_fund_months != null && data.emergency_fund_months > 0 ? <MonthCells months={data.emergency_fund_months} /> : null}
          <dl className="tnum grid gap-2.5 text-label">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">현금성 자산<span className="block text-caption">{data.asset_snapshot_date ? `${formatDateKo(data.asset_snapshot_date)} 스냅샷` : '스냅샷 없음'}{(data.cash_like_name_rule_total ?? 0) > 0 ? `, 그중 이름으로 판단 ${formatNetWon(data.cash_like_name_rule_total ?? 0)}` : ''}</span></dt>
              <dd className="shrink-0 font-semibold">{data.cash_like_total != null ? formatNetWon(data.cash_like_total) : EM_DASH}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground"><span className="inline-flex items-center gap-0.5">한 달 보호 지급<InfoTooltip label="한 달 보호 지급" content="대출·할부를 포함해 조정 가능성이 ‘보호’인 지출입니다." /></span><span className="block text-caption">{baselineText(data)}</span></dt>
              <dd className="shrink-0 font-semibold">{data.monthly_protected_outflow != null ? formatNetWon(data.monthly_protected_outflow) : EM_DASH}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">조정 가능성 미정 비중<span className="block text-caption">한 달 중앙값 {data.monthly_adjustability_undecided_outflow != null ? formatNetWon(data.monthly_adjustability_undecided_outflow) : EM_DASH}{hasUndecidedExpenses(data) ? <><Gap /><Link to="/cleanup/inbox" className="font-medium text-accent hover:underline">분류하러 가기</Link></> : null}</span></dt>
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
