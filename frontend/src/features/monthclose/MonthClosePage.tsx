import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { Card } from '../../ds/Card'
import { NativeSelect } from '../../components/ui/select'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useDataStatus, useMonthlyFlow, useMonthProjection, useReadDataStatus } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import type { MonthlyFlowMonth } from '../../types/metrics'
import { AmountDrilldown, type DrillTarget } from '../analysis/AmountDrilldown'
import { SpendingReferenceCard } from '../analysis/SpendingReferenceCard'
import type { FlowMeasureKey } from '../analysis/flowMeasures'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { MonthCoverageLabel } from '../analysis/MonthCoverageLabel'
import { FlowTable } from './FlowTable'
import { ForecastCard } from './ForecastCard'
import { TrendCard } from './TrendCard'
import { CleanupChecklist, CoreFlowSummary, HomeKpis } from './HomeOverview'
import { Button } from '../../components/ui/button'
import { formatSignedWon } from '../../ds/format'

type DrillArea = 'closed' | 'progress'

interface DrillState {
  area: DrillArea
  target: Extract<DrillTarget, { kind: 'flow' }>
}

/** 월 결산 — 첫 화면 (Implentation-plan.md 3.1, Q1). */
export function MonthClosePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const status = useDataStatus()
  const flow = useMonthlyFlow()
  const projection = useMonthProjection()
  const coverage = useReadDataStatus()
  const [drill, setDrill] = useState<DrillState | null>(null)
  const [forecastOpen, setForecastOpen] = useState(false)

  const closedPeriods = status.data?.closed_periods ?? []
  const lastClosed = status.data?.as_of.last_closed_period ?? null
  const inProgressPeriod = status.data?.in_progress_period ?? null
  const requested = searchParams.get('month')
  const selectedPeriod = requested && closedPeriods.includes(requested) ? requested : lastClosed
  const items = flow.data?.items ?? []
  const selectedMonth = items.find((item) => item.period === selectedPeriod && item.month_status === 'closed') ?? null
  const latest = items.find((item) => item.period === lastClosed && item.month_status === 'closed')
  const inProgressMonth = items.find((item) => item.period === inProgressPeriod && item.month_status === 'in_progress') ?? null
  const nonKrwCount = flow.data?.contract.non_krw_transaction_count ?? 0

  function selectMonth(period: string) {
    setDrill(null)
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (period === lastClosed) next.delete('month')
      else next.set('month', period)
      return next
    }, { replace: true })
  }

  function toggle(area: DrillArea, month: MonthlyFlowMonth, measure: FlowMeasureKey) {
    setDrill((current) =>
      current && current.area === area && current.target.measure === measure ? null : { area, target: { kind: 'flow', measure, month } },
    )
  }

  function drilldownFor(area: DrillArea) {
    if (!drill || drill.area !== area) return null
    return (
      <AmountDrilldown
        target={drill.target}
        nonKrwCount={nonKrwCount}
        onClose={() => setDrill(null)}
        onNavigate={(target) => {
          if (target.kind === 'flow') setDrill({ area, target })
        }}
      />
    )
  }

  const monthPicker = closedPeriods.length > 0 ? (
    <label className="flex items-center gap-2 text-caption text-text-muted">
      마감월
      <NativeSelect aria-label="결산할 마감월" value={selectedPeriod ?? ''} onChange={(event) => selectMonth(event.target.value)}>
        {[...closedPeriods].reverse().map((period) => (
          <option key={period} value={period}>{formatPeriodKo(period)}</option>
        ))}
      </NativeSelect>
    </label>
  ) : null

  const loading = status.isLoading || flow.isLoading
  const loadError = status.error ?? flow.error
  const noTransactions = status.data != null && status.data.as_of.transaction_as_of == null

  const forecast = !projection.error && projection.data?.data?.period === inProgressPeriod ? projection.data?.data : undefined
  const forecastStatus = !inProgressPeriod ? '진행월 없음'
    : projection.isLoading ? '조회 중'
      : forecast?.projected_month_end_net != null && forecast.completeness?.full_projection_available
        ? '산출 가능' : '보류'

  return (
    <>
      <PageHeader title="홈" controls={monthPicker}
        meta={!loading && !loadError && nonKrwCount > 0 ? <span className="flex items-center gap-1">
          <Badge variant="neutral">원화 외 {nonKrwCount}건</Badge>
          <InfoTooltip label="원화 외 거래" content="원화가 아닌 거래는 모든 합계에서 빠져 있습니다." />
        </span> : undefined}
      />
      {loading ? (
        <Card title="월 결산"><ListSkeleton rows={8} /></Card>
      ) : loadError ? (
        <Card title="월 결산">
          <ErrorState
            message={loadErrorMessage(loadError)}
            onRetry={() => {
              void status.refetch()
              void flow.refetch()
            }}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          <HomeKpis latest={latest} period={lastClosed} />
          {noTransactions ? (
            <Card title="시작하기">
              <EmptyState
                message="아직 가져온 거래가 없습니다. BankSalad 내보내기 파일을 올리면 월 결산이 채워집니다."
                actionLabel="가져오기로 가기"
                actionTo="/records/import"
              />
            </Card>
          ) : (
            <div className={lastClosed && selectedMonth ? 'grid min-w-0 gap-4 lg:grid-cols-2' : 'grid min-w-0 gap-4'}>
              {lastClosed ? (
                <TrendCard
                  items={items.filter((item) => item.month_status === 'closed')}
                  coveragePeriods={coverage.data?.data.periods}
                  coverageError={coverage.error}
                  endPeriod={lastClosed}
                  firstPeriod={status.data?.as_of.first_transaction_date?.slice(0, 7) ?? null}
                  selectedPeriod={selectedPeriod}
                  onSelect={selectMonth}
                />
              ) : null}
              {selectedMonth ? <CoreFlowSummary month={selectedMonth} /> : null}
            </div>
          )}

          <CleanupChecklist />

          {!noTransactions && (
            <section aria-label="진행월과 월말 전망" className="rounded-lg border border-ui-border bg-card text-card-foreground">
              <Button variant="ghost" className="h-auto w-full flex-wrap justify-start gap-x-3 rounded-lg py-2.5 text-left"
                aria-expanded={forecastOpen} aria-controls="home-forecast-details"
                onClick={() => {
                  if (forecastOpen && drill?.area === 'progress') setDrill(null)
                  setForecastOpen(!forecastOpen)
                }}>
                <ChevronDown className={forecastOpen ? 'size-4 rotate-180' : 'size-4'} aria-hidden="true" />
                <span>진행월 관측 누적</span>
                <span className="tnum">{inProgressMonth ? formatSignedWon(inProgressMonth.residual) : '—'}</span>
                <span className="rounded-md border border-estimate-border bg-estimate-bg px-1.5 py-0.5 text-xs text-estimate">전망 {forecastStatus}</span>
              </Button>
              <div id="home-forecast-details" hidden={!forecastOpen}>
                {forecastOpen && (
                  <div className="grid gap-3 p-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                    <Card
                      title={inProgressPeriod ? `${formatPeriodKo(inProgressPeriod)} 지금까지` : '진행월'}
                      summary={inProgressPeriod ? `관측 기준일 ${formatDateKo(status.data?.as_of.transaction_as_of)}` : undefined}
                      meta={inProgressPeriod ? "관측 누적입니다. 비율과 지난달 전체 대비 증감은 내지 않습니다." : undefined}
                    >
                      {inProgressMonth ? (
                        <FlowTable month={inProgressMonth} variant="compact"
                          caption={`${inProgressMonth.period} 관측 누적`}
                          openMeasure={drill?.area === 'progress' ? drill.target.measure : null}
                          onToggle={(measure) => toggle('progress', inProgressMonth, measure)}
                          drilldown={drilldownFor('progress')}
                        />
                      ) : <EmptyState message="진행 중인 달이 없습니다. 마지막 거래가 그 달 말일이면 모든 달이 마감월입니다." />}
                    </Card>
                    <ForecastCard
                      projection={projection.data?.data} isLoading={projection.isLoading} error={projection.error}
                      onRetry={() => void projection.refetch()} inProgressPeriod={inProgressPeriod}
                    />
                  </div>
                )}
              </div>
            </section>
          )}

          <Card
            title={
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {selectedPeriod ? `${formatPeriodKo(selectedPeriod)} 월 흐름표` : '월 흐름표'}
                {selectedMonth ? <Badge variant="neutral">마감월</Badge> : null}
                <MonthCoverageLabel month={coverage.data?.data.periods.find((month) => month.period === selectedPeriod)} />
              </span>
            }
            meta="모든 거래가 정확히 한 줄에 들어갑니다. 금액을 누르면 산식, 포함·제외, 해당 거래가 그 자리에서 열립니다."
          >
            {selectedMonth ? (
              <FlowTable
                month={selectedMonth}
                caption={`${selectedMonth.period} 월 흐름표`}
                openMeasure={drill?.area === 'closed' ? drill.target.measure : null}
                onToggle={(measure) => toggle('closed', selectedMonth, measure)}
                drilldown={drilldownFor('closed')}
              />
            ) : <EmptyState message="아직 마감된 달이 없습니다. 거래 자료가 한 달의 말일까지 오면 그 달의 흐름표가 여기에 나옵니다." />}
          </Card>

          {selectedPeriod ? <SpendingReferenceCard period={selectedPeriod} /> : null}
          <Link
            to={selectedPeriod ? `/analysis?period=${selectedPeriod}` : '/analysis'}
            className="inline-flex items-center gap-1 text-caption font-medium text-transfer hover:underline"
          >
            이 달의 지출을 카테고리·거래처로 나눠 보기
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      )}
    </>
  )
}
