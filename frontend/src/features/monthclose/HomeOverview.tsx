import { Figures } from '../../ds/layout'
import { WAITING_FIGURE } from '../../ds/waitingFigure'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import { useNetWorthHistory } from '../../hooks/useAssets'
import { useCommitments } from '../../hooks/useMetrics'
import type { MonthlyFlowMonth } from '../../types/metrics'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage, sharePct } from '../analysis/text'

function parseDecimal(value: string | null | undefined): number | null {
  if (value == null || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** 맨 위 네 숫자. 순자산·약정은 가장 최근 기록, 나머지는 고른 달의 값이다. */
export function HomeFigures({ month, period, loading = false }: { month: MonthlyFlowMonth | null; period: string | null; loading?: boolean }) {
  const history = useNetWorthHistory()
  const commitments = useCommitments(null)
  const sorted = [...(history.data?.items ?? [])].sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date))
  const current = sorted[sorted.length - 1]
  const netWorth = parseDecimal(current?.net_worth)
  const previous = parseDecimal(sorted[sorted.length - 2]?.net_worth)
  const change = netWorth != null && previous != null ? netWorth - previous : null
  const compact = { compact: true }
  const burden = commitments.data?.data.totals.monthly_burden_recorded
  const name = period ? `${Number(period.slice(5))}월` : null
  return (
    <section aria-label="핵심 지표" aria-busy={loading || history.isLoading || commitments.isLoading}>
      <Figures items={[
        {
          label: '순자산',
          ...(history.isLoading ? WAITING_FIGURE : {
            value: netWorth != null ? formatNetWon(netWorth, compact) : '—',
            note: history.error ? loadErrorMessage(history.error) : current ? `${formatDateKo(current.snapshot_date)}${change != null ? `, 직전보다 ${formatSignedWon(change, compact)}` : ''}` : '자산 기록 없음',
          }),
        },
        {
          label: name ? `${name}에 남은 돈` : '남은 돈',
          help: '들어온 돈에서 나간 돈을 뺀 값입니다. 계좌 잔액이 아닙니다.',
          ...(loading ? WAITING_FIGURE : {
            value: month ? formatSignedWon(month.residual) : '—',
            note: !month ? '마감월 자료 없음' : month.residual_rate == null ? '들어온 돈 대비 비율 없음' : `들어온 돈의 ${sharePct(month.residual_rate)}`,
          }),
        },
        {
          label: name ? `${name} 조정 가능 지출 전체` : '조정 가능 지출 전체',
          help: '아래 그림의 조정 가능은 그때그때 쓴 돈만입니다. 여기에는 조정 가능으로 정한 정기 지급까지 더했습니다.',
          ...(loading ? WAITING_FIGURE : {
            value: month ? formatNetWon(month.adjustable_spend) : '—',
            note: month ? `그중 정기 지급 ${formatNetWon(month.adjustable_spend - month.ad_hoc_adjustable_total)}` : '마감월 자료 없음',
          }),
        },
        {
          label: '기록된 월 약정',
          help: '진행 중인 대출, 할부, 정기 지급을 더한 값입니다. 월 금액을 알 수 없는 약정은 빠져 있습니다.',
          ...(commitments.isLoading ? WAITING_FIGURE : {
            value: burden == null ? '—' : formatNetWon(burden),
            note: commitments.error ? loadErrorMessage(commitments.error) : undefined,
          }),
        },
      ]} />
    </section>
  )
}
