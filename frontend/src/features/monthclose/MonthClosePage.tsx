import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { Badge } from '../../ds/Badge'
import { PageBody, Panel, Section } from '../../ds/layout'
import { ChartSkeleton, RowsSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useDataStatus, useMonthlyFlow, useReadDataStatus, useReadHygieneSummary } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import type { MonthlyFlowMonth } from '../../types/metrics'
import { AmountDrilldown, type DrillTarget } from '../analysis/AmountDrilldown'
import { MonthStepper, MonthStepperSkeleton } from '../analysis/MonthStepper'
import { SpendingReferenceCard } from '../analysis/SpendingReferenceCard'
import type { FlowMeasureKey } from '../analysis/flowMeasures'
import { loadErrorMessage } from '../analysis/text'
import { HygieneList } from '../data/HygieneList'
import { HomeFigures } from './HomeOverview'
import { MoneyFlow } from './MoneyFlow'
import { MonthToDate } from './MonthToDate'
import { TrendCard } from './TrendCard'

type DrillArea = 'closed' | 'progress'

interface DrillState {
  area: DrillArea
  target: Extract<DrillTarget, { kind: 'flow' }>
}

function CleanupSection() {
  const hygiene = useReadHygieneSummary()
  return (
    <Section title="정리할 것" help="한 거래가 여러 항목에 들어갈 수 있어 합계를 내지 않습니다.">
      {hygiene.error ? <Panel className="p-5"><ErrorState message={loadErrorMessage(hygiene.error)} onRetry={() => void hygiene.refetch()} /></Panel>
        : hygiene.data ? <HygieneList items={hygiene.data.data.items} />
          : <RowsSkeleton rows={3} height={67} />}
    </Section>
  )
}

/** 월 결산 — 첫 화면 (Implentation-plan.md 3.1, Q1). */
export function MonthClosePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const status = useDataStatus()
  const flow = useMonthlyFlow()
  const coverage = useReadDataStatus()
  const [drill, setDrill] = useState<DrillState | null>(null)

  const closedPeriods = status.data?.closed_periods ?? []
  const lastClosed = status.data?.as_of.last_closed_period ?? null
  const inProgressPeriod = status.data?.in_progress_period ?? null
  const requested = searchParams.get('month')
  const selectedPeriod = requested && closedPeriods.includes(requested) ? requested : lastClosed
  const items = flow.data?.items ?? []
  const selectedMonth = items.find((item) => item.period === selectedPeriod && item.month_status === 'closed') ?? null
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

  const loading = status.isLoading || flow.isLoading
  const loadError = status.error ?? flow.error
  const noTransactions = status.data != null && status.data.as_of.transaction_as_of == null

  return (
    <>
      <PageHeader title="홈"
        controls={closedPeriods.length > 0 ? <MonthStepper label="결산할 마감월" periods={closedPeriods} value={selectedPeriod} onChange={selectMonth} /> : status.isLoading ? <MonthStepperSkeleton /> : null}
        meta={!loading && !loadError && nonKrwCount > 0 ? <span className="flex items-center gap-1">
          <Badge variant="neutral">원화 외 {nonKrwCount}건</Badge>
          <InfoTooltip label="원화 외 거래" content="원화가 아닌 거래는 모든 합계에서 빠져 있습니다." />
        </span> : undefined}
      />
      {loading ? (
        <PageBody>
          <HomeFigures month={null} period={null} loading />
          <Section title="돈의 흐름"><Panel className="p-4 md:p-5"><ChartSkeleton height={380} /></Panel></Section>
        </PageBody>
      ) : loadError ? (
        <Panel className="p-5">
          <ErrorState message={loadErrorMessage(loadError)} onRetry={() => { void status.refetch(); void flow.refetch() }} />
        </Panel>
      ) : (
        <PageBody>
          <HomeFigures month={selectedMonth} period={selectedPeriod} />
          {noTransactions ? (
            <Section title="시작하기">
              <Panel className="p-5"><EmptyState message="아직 가져온 거래가 없습니다. BankSalad 내보내기 파일을 올리면 월 결산이 채워집니다." actionLabel="가져오기로 가기" actionTo="/records/import" /></Panel>
            </Section>
          ) : <>
            {selectedMonth ? (
              <div className="grid gap-3">
                <MoneyFlow
                  month={selectedMonth}
                  coverage={coverage.data?.data.periods.find((month) => month.period === selectedPeriod)}
                  open={drill?.area === 'closed' ? drill.target.measure : null}
                  onToggle={(measure) => toggle('closed', selectedMonth, measure)}
                  drilldown={drilldownFor('closed')}
                />
                <Link to={`/analysis?period=${selectedMonth.period}`} className="inline-flex items-center gap-1 justify-self-start text-label font-medium text-accent hover:underline">
                  이 달의 지출을 카테고리·거래처로 나눠 보기<ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <Section title="돈의 흐름"><Panel className="p-5"><EmptyState message="아직 마감된 달이 없습니다. 거래 자료가 한 달의 말일까지 오면 그 달의 흐름이 여기에 나옵니다." /></Panel></Section>
            )}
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
            <MonthToDate
              period={inProgressPeriod}
              month={inProgressMonth}
              asOf={status.data?.as_of.transaction_as_of}
              open={drill?.area === 'progress' ? drill.target.measure : null}
              onToggle={(measure) => { if (inProgressMonth) toggle('progress', inProgressMonth, measure) }}
              onCollapse={() => { if (drill?.area === 'progress') setDrill(null) }}
              drilldown={drilldownFor('progress')}
            />
          </>}
          <CleanupSection />
          {selectedPeriod ? <SpendingReferenceCard period={selectedPeriod} /> : null}
        </PageBody>
      )}
    </>
  )
}
