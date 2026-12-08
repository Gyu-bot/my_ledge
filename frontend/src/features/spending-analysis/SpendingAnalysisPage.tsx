import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { TitledCard } from '../../components/ui/card'
import { NativeSelect } from '../../components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import { useDataStatus, useMonthlyFlow } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import type { BaselineMethod, OneOffMode, SpendScope } from '../../types/metrics'
import { DataStatusStrip } from '../analysis/DataStatusStrip'
import { formatPeriodKo } from '../analysis/periods'
import { QueryMessage } from './AnalysisPrimitives'
import { CategoryView } from './CategoryView'
import { LeversView } from './LeversView'
import { MonthlyFlowView } from './MonthlyFlowView'
import { NewPurchaseCard } from './NewPurchaseCard'
import { ReviewItemsCard } from './ReviewItemsCard'
import type { AnalysisBasis } from './analysisModel'

export function SpendingAnalysisPage() {
  const [params, setParams] = useSearchParams()
  const status = useDataStatus()
  const closed = status.data?.closed_periods ?? []
  const inProgress = status.data?.in_progress_period ?? null
  const lastClosed = status.data?.as_of.last_closed_period ?? null
  const periods = [...(inProgress ? [inProgress] : []), ...closed.slice().reverse()]
  const requested = params.get('period')
  const period = requested != null && periods.includes(requested) ? requested : (lastClosed ?? inProgress)
  const selected = params.get('category')
  const requestedView = params.get('view')
  const view = requestedView === 'flow' || requestedView === 'levers' ? requestedView : 'category'
  const baseline: BaselineMethod = params.get('baseline') === 'previous_month' ? 'previous_month' : 'median_of_recent_closed_months'
  const spend_scope: SpendScope = params.get('spend_scope') === 'living' ? 'living' : 'total'
  const oneOffMode = params.get('one_off')
  const one_off: OneOffMode = oneOffMode === 'include' || oneOffMode === 'only' ? oneOffMode : 'exclude'
  const basis: AnalysisBasis | null = period ? { period, one_off, spend_scope } : null

  function set(name: string, value: string | null) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value === null) next.delete(name)
      else next.set(name, value)
      return next
    }, { replace: true })
  }

  return <>
    <PageHeader title="지출 분석" />
    <DataStatusStrip />
    {status.isLoading || status.error ? <QueryMessage loading={status.isLoading} error={status.error} retry={() => void status.refetch()} /> : !basis ? (
      <TitledCard title="시작하기"><p className="mb-3 text-sm text-muted-foreground">아직 가져온 거래가 없습니다. BankSalad 내보내기 파일을 올리면 지출 분석이 채워집니다.</p><Button asChild><Link to="/data/import">가져오기로 가기</Link></Button></TitledCard>
    ) : <Tabs value={view} onValueChange={(next) => set('view', next)} className="grid min-w-0 gap-4">
      <TabsList aria-label="지출 분석 보기">
        <TabsTrigger value="flow">월 흐름</TabsTrigger>
        <TabsTrigger value="category">카테고리 변화</TabsTrigger>
        <TabsTrigger value="levers">줄일 수 있는 지출</TabsTrigger>
      </TabsList>
      <div className="flex flex-wrap gap-2 rounded-lg border border-ui-border bg-card p-2 text-sm">
        <label className="flex max-w-full flex-wrap items-center gap-1.5">대상 달
          <NativeSelect aria-label="분석할 달" value={basis.period} onChange={(event) => set('period', event.target.value)}>
            {periods.map((choice) => <option key={choice} value={choice}>{formatPeriodKo(choice)}{choice === inProgress ? ' (진행월)' : ''}</option>)}
          </NativeSelect>
        </label>
        <label className="flex flex-wrap items-center gap-1.5">지출 범위
          <NativeSelect value={spend_scope} onChange={(event) => set('spend_scope', event.target.value)}><option value="total">총지급</option><option value="living">생활지출</option></NativeSelect>
        </label>
        <label className="flex flex-wrap items-center gap-1.5">일회성
          <NativeSelect value={one_off} onChange={(event) => set('one_off', event.target.value)}><option value="exclude">경상 · 일회성 제외</option><option value="include">일회성 포함</option><option value="only">일회성만</option></NativeSelect>
        </label>
        {view === 'category' && <label className="flex flex-wrap items-center gap-1.5">거래처 비교 기준
          <NativeSelect value={baseline} onChange={(event) => set('baseline', event.target.value)}><option value="median_of_recent_closed_months">최근 마감월 중앙값</option><option value="previous_month">전달</option></NativeSelect>
        </label>}
      </div>
      {basis.period === inProgress && <p role="note" className="rounded-md border border-warn-border bg-warn-bg px-3 py-2 text-sm text-warn">
        진행월(부분 기록)입니다. 거래 기준일까지 기록되었으며 같은 경과일로 비교합니다.
      </p>}
      <TabsContent value="flow" className="min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring">{view === 'flow' && (lastClosed ? <MonthlyFlowView closedPeriod={basis.period === inProgress ? lastClosed : basis.period} basis={basis} /> : <TitledCard title="최근 12개 마감월"><p>마감월 자료 없음</p></TitledCard>)}</TabsContent>
      <TabsContent value="category" className="min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring">{view === 'category' && <CategoryView basis={basis} baseline={baseline} selected={selected} observed={new Set(periods)} asOf={status.data?.as_of.transaction_as_of ?? null} onSelect={(category) => set('category', category)} />}</TabsContent>
      <TabsContent value="levers" className="min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring">{view === 'levers' && <LeversView basis={basis} observed={periods.includes(basis.period)} />}</TabsContent>
      {view !== 'flow' && <AnalysisReviewCards period={basis.period} />}
    </Tabs>}
  </>
}

function AnalysisReviewCards({ period }: { period: string }) {
  const flow = useMonthlyFlow({ start_period: period, end_period: period })
  const month = flow.data?.items.find((item) => item.period === period) ?? null
  return <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[repeat(2,minmax(0,1fr))]">
    {flow.isLoading || flow.error ? <TitledCard title="기존 할부 회차를 뺀 지출"><QueryMessage loading={flow.isLoading} error={flow.error} retry={() => void flow.refetch()} /></TitledCard> : <NewPurchaseCard key={period} month={month} />}
    <ReviewItemsCard period={period} />
  </div>
}
