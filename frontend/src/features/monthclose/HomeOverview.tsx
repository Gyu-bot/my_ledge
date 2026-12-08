import type { ReactNode } from 'react'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Card, CardContent, CardHeader, CardTitle, TitledCard } from '../../components/ui/card'
import { ErrorState } from '../../ds/States'
import { formatNetWon, formatSignedWon } from '../../ds/format'
import { useNetWorthHistory } from '../../hooks/useAssets'
import { useCommitments, useMonthlyFlowComparison, useReadHygieneSummary } from '../../hooks/useMetrics'
import { cn } from '../../lib/utils'
import type { MonthlyFlowMonth } from '../../types/metrics'
import { BasisNote } from '../analysis/ComparisonBasis'
import { formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage, sharePct } from '../analysis/text'
import { HygieneItems } from '../data/HygieneItems'

function signedTone(amount: number | null | undefined) {
  return amount == null || amount === 0 ? undefined : amount < 0 ? 'text-expense' : 'text-income'
}

function Kpi({ title, value, basis, help, valueTone }: { title: string; value: string; basis?: ReactNode; help?: string; valueTone?: string }) {
  return <Card className="flex h-full flex-col">
    <CardHeader><div className="flex items-center gap-1"><CardTitle className="break-keep text-sm text-muted-foreground">{title}</CardTitle><InfoTooltip label={title} content={help} /></div></CardHeader>
    <CardContent className="space-y-1 pt-2">
      <p className={cn('tnum break-words text-xl font-semibold xl:text-2xl', valueTone)} title={value}>{value}</p>
      {basis && <p className="break-keep text-xs text-muted-foreground">{basis}</p>}
    </CardContent>
  </Card>
}

function parseDecimal(value: string | null | undefined): number | null {
  if (value == null || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function HomeKpis({ latest, period }: { latest: MonthlyFlowMonth | undefined; period: string | null }) {
  const history = useNetWorthHistory()
  const commitments = useCommitments(null)
  const sorted = [...(history.data?.items ?? [])].sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date))
  const current = sorted[sorted.length - 1]
  const previous = sorted[sorted.length - 2]
  const currentNetWorth = parseDecimal(current?.net_worth)
  const previousNetWorth = parseDecimal(previous?.net_worth)
  const netWorthChange = currentNetWorth != null && previousNetWorth != null ? currentNetWorth - previousNetWorth : null
  const compact = { compact: true }
  const monthlyBurden = commitments.data?.data.totals.monthly_burden_recorded
  const periodLabel = period ? formatPeriodKo(period) : '마감월 자료 없음'
  return (
    <section aria-label="핵심 지표" className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
      <Kpi title="순자산" value={currentNetWorth != null ? formatNetWon(currentNetWorth, compact) : '—'}
        valueTone={currentNetWorth != null && currentNetWorth < 0 ? 'text-expense' : undefined}
        basis={history.error ? loadErrorMessage(history.error) : <>스냅샷 기준일 {current?.snapshot_date ?? '—'}{netWorthChange != null && <> · 직전 대비 <span className={signedTone(netWorthChange)}>{formatSignedWon(netWorthChange, compact)}</span></>}</>} />
      <Kpi title="최근 마감월 현금 잔여" value={latest ? formatSignedWon(latest.residual, compact) : '—'}
        valueTone={signedTone(latest?.residual)}
        basis={`${periodLabel} · 잔여율 ${sharePct(latest?.residual_rate)}`} />
      <Kpi title="조정 가능 지출" value={latest ? formatNetWon(latest.adjustable_spend, compact) : '—'}
        basis={`${periodLabel} · 미정 비중 ${sharePct(latest?.adjustability_undecided_share)}`} />
      <Kpi title="월 약정 부담" value={monthlyBurden == null ? '—' : formatNetWon(monthlyBurden, compact)}
        basis={commitments.error ? loadErrorMessage(commitments.error) : '대출·할부·정기 지급의 기록 합계'}
        help="기록된 진행 중 약정 기준" />
    </section>
  )
}

export function CleanupChecklist() {
  const hygiene = useReadHygieneSummary()
  return (
    <TitledCard title="업로드 후 정리 체크리스트" description="같은 거래가 여러 항목에 포함될 수 있어 건수와 금액을 합산하지 않습니다.">
      {hygiene.error ? <ErrorState message={loadErrorMessage(hygiene.error)} onRetry={() => void hygiene.refetch()} />
        : hygiene.data ? <HygieneItems items={hygiene.data.data.items} />
          : <p role="status" className="break-keep text-sm text-muted-foreground">정리 항목 조회 중</p>}
    </TitledCard>
  )
}

const flowSegments = [
  { key: 'committed_total', label: '약정', color: 'var(--ds-flow-committed)' },
  { key: 'ad_hoc_protected_total', label: '수시 보호', color: 'var(--ds-flow-protected)' },
  { key: 'ad_hoc_adjustable_total', label: '수시 조정 가능', color: 'var(--ds-flow-adjustable)' },
  { key: 'undecided_total', label: '미정', color: 'var(--ds-flow-undecided)' },
  { key: 'residual', label: '잔여', color: 'var(--ds-flow-residual)' },
] as const

const comparisonKeys: ReadonlySet<string> = new Set(['income_total', 'total_outflow', 'residual'])

export function CoreFlowSummary({ month }: { month: MonthlyFlowMonth }) {
  const comparison = useMonthlyFlowComparison(month.period, 'median_of_recent_closed_months')
  const comparisonItems = comparison.data?.measures.filter((item) => comparisonKeys.has(item.key)) ?? []
  const income = month.income_total > 0 ? month.income_total : null
  const segments = flowSegments.map(({ key, label, color }) => ({ key, label, color, value: month[key] }))
  const stacked = income != null && segments.every(({ value }) => value >= 0)

  return (
    <TitledCard title="수입 대비 핵심 흐름" summary={formatPeriodKo(month.period)}>
      {stacked && (
        <div aria-hidden="true" className="mb-3 flex h-3 overflow-hidden rounded-full bg-secondary">
          {segments.map(({ label, color, value }) => (
            <div key={label} style={{ width: `${value / income * 100}%`, backgroundColor: color }} />
          ))}
        </div>
      )}
      {!stacked && <p className="mb-2 text-xs text-muted-foreground">{income ? '적자 또는 순환급이 있어 단일 구성비 대신 항목별 비율을 표시합니다.' : '양의 수입 기록이 없어 수입 대비 비율을 내지 않습니다.'}</p>}
      <dl className="divide-y divide-border-subtle text-xs">
        {segments.map(({ key, label, value, color }) => (
          <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2">
            <dt className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: color }} />{label}</dt>
            <dd className="tnum text-right">{key === 'residual' ? formatSignedWon(value) : formatNetWon(value)}</dd>
            <dd className="tnum min-w-10 text-right text-muted-foreground">{sharePct(income == null ? null : value / income)}</dd>
            {income != null && !stacked && (
              <div aria-hidden="true" className="col-span-full h-1.5 rounded-full bg-secondary">
                <div className="h-full rounded-full" style={{ width: `${Math.min(Math.abs(value / income), 1) * 100}%`, backgroundColor: color }} />
              </div>
            )}
          </div>
        ))}
      </dl>
      <section aria-label="기준 대비 변화" className="mt-3 space-y-2 border-t border-ui-border pt-3">
        <div className="flex items-center gap-1"><h3 className="text-sm font-semibold">최근 6개 마감월 중앙값 대비</h3><InfoTooltip label="최근 6개 마감월 중앙값 대비" content={comparison.data && <BasisNote basis={comparison.data.comparison} />} /></div>
        {comparison.error ? <ErrorState message={loadErrorMessage(comparison.error)} onRetry={() => void comparison.refetch()} />
          : comparison.isLoading ? <p role="status" className="text-xs text-muted-foreground">비교 자료 조회 중</p>
            : comparison.data && <>
              <dl className="space-y-1 text-xs">
                {comparisonItems.map(({ key, label, baseline_amount, change_amount }) => (
                  <div key={key} className="flex flex-wrap justify-between gap-x-2">
                    <dt>{label}</dt>
                    <dd className="tnum">{baseline_amount == null || change_amount == null
                      ? '비교 불가' : `기준 ${formatNetWon(baseline_amount)} · 차이 ${formatSignedWon(change_amount)}`}</dd>
                  </div>
                ))}
              </dl>
            </>}
      </section>
    </TitledCard>
  )
}
