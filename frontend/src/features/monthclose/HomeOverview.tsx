import { Figures } from '../../ds/layout'
import { WAITING_FIGURE } from '../../ds/waitingFigure'
import { formatNetWon, formatSignedWon, formatWon } from '../../ds/format'
import { useNetWorthHistory } from '../../hooks/useAssets'
import { useMonthlyFlowComparison } from '../../hooks/useMetrics'
import type { MonthlyFlowMonth } from '../../types/metrics'
import { BasisNote } from '../analysis/ComparisonBasis'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage, sharePct } from '../analysis/text'

function parseDecimal(value: string | null | undefined): number | null {
  if (value == null || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function changeText(change: number): string {
  return change === 0 ? '최근 6개월 중앙값과 같음' : `최근 6개월 중앙값보다 ${formatWon(change)} ${change > 0 ? '많음' : '적음'}`
}

/** 맨 위 두 숫자. 남은 돈은 고른 달, 순자산은 가장 최근 기록이다. */
export function HomeFigures({ month, period, loading = false }: { month: MonthlyFlowMonth | null; period: string | null; loading?: boolean }) {
  const history = useNetWorthHistory()
  const comparison = useMonthlyFlowComparison(month?.period ?? null, 'median_of_recent_closed_months')
  const residualChange = comparison.data?.measures.find((measure) => measure.key === 'residual')?.change_amount
  const sorted = [...(history.data?.items ?? [])].sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date))
  const current = sorted[sorted.length - 1]
  const netWorth = parseDecimal(current?.net_worth)
  const previous = parseDecimal(sorted[sorted.length - 2]?.net_worth)
  const change = netWorth != null && previous != null ? netWorth - previous : null
  const compact = { compact: true }
  return (
    <section aria-label="핵심 지표" aria-busy={loading || history.isLoading}>
      <Figures items={[
        {
          label: period ? `${Number(period.slice(5))}월에 남은 돈` : '남은 돈',
          help: <div className="space-y-1">
            <p>들어온 돈에서 나간 돈을 뺀 값입니다. 계좌 잔액이 아닙니다.</p>
            {residualChange != null && comparison.data ? <BasisNote basis={comparison.data.comparison} /> : null}
          </div>,
          ...(loading ? WAITING_FIGURE : {
            value: month ? formatSignedWon(month.residual) : '—',
            note: !month ? '마감월 자료 없음' : [
              month.residual_rate == null ? null : `들어온 돈의 ${sharePct(month.residual_rate)}`,
              residualChange == null ? null : changeText(residualChange),
            ].filter(Boolean).join(', ') || '들어온 돈 대비 비율 없음',
          }),
        },
        {
          label: '순자산',
          ...(history.isLoading ? WAITING_FIGURE : {
            value: netWorth != null ? formatNetWon(netWorth, compact) : '—',
            note: history.error ? loadErrorMessage(history.error) : current ? `${formatDateKo(current.snapshot_date)}${change != null ? `, 직전보다 ${formatSignedWon(change, compact)}` : ''}` : '자산 기록 없음',
          }),
        },
      ]} />
    </section>
  )
}
