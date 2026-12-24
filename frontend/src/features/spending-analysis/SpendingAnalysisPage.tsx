import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { Notice, PageBody, Panel } from '../../ds/layout'
import { useDataStatus } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import type { BaselineMethod, OneOffMode, SpendScope } from '../../types/metrics'
import { MonthStepper, MonthStepperSkeleton } from '../analysis/MonthStepper'
import { QueryMessage } from './AnalysisPrimitives'
import { CategoryView } from './CategoryView'
import { LeversView } from './LeversView'
import { MonthlyFlowView } from './MonthlyFlowView'
import { ReviewItemsCard } from './ReviewItemsCard'
import type { AnalysisBasis } from './analysisModel'

const SCOPES = [{ value: 'total', label: '나간 돈 전체' }, { value: 'living', label: '대출 빼고' }] as const
const ONE_OFF = [{ value: 'include', label: '일회성 포함' }, { value: 'exclude', label: '제외' }, { value: 'only', label: '일회성만' }] as const
const BASELINES = [{ value: 'median_of_recent_closed_months', label: '6개월 중앙값과' }, { value: 'previous_month', label: '직전 달과' }] as const
const CONTENT = 'min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function SpendingAnalysisPage() {
  const [params, setParams] = useSearchParams()
  const status = useDataStatus()
  const closed = status.data?.closed_periods ?? []
  const inProgress = status.data?.in_progress_period ?? null
  const lastClosed = status.data?.as_of.last_closed_period ?? null
  const periods = [...(inProgress ? [inProgress] : []), ...closed.slice().reverse()]
  const requested = params.get('period')
  // 마지막 마감월에 기록이 없으면 고를 수 있는 가장 최근 마감월을 본다.
  const latestClosed = lastClosed != null && closed.includes(lastClosed) ? lastClosed : closed[closed.length - 1]
  const period = requested != null && periods.includes(requested) ? requested : (latestClosed ?? inProgress)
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
    <PageHeader title="지출 분석"
      controls={basis ? <MonthStepper label="분석할 달" periods={periods} inProgress={inProgress} value={basis.period} onChange={(next) => set('period', next)} /> : status.isLoading ? <MonthStepperSkeleton /> : null} />
    {status.isLoading || status.error ? <QueryMessage loading={status.isLoading} error={status.error} retry={() => void status.refetch()} /> : !basis ? (
      <Panel className="grid justify-items-start gap-3 p-5"><p className="text-label text-muted-foreground">아직 가져온 거래가 없습니다. BankSalad 내보내기 파일을 올리면 지출 분석이 채워집니다.</p><Button asChild><Link to="/records/import">가져오기로 가기</Link></Button></Panel>
    ) : <Tabs value={view} onValueChange={(next) => set('view', next)} className="min-w-0">
      <PageBody>
        <div className="grid min-w-0 gap-5">
          <TabsList aria-label="지출 분석 보기">
            <TabsTrigger value="category">카테고리</TabsTrigger>
            <TabsTrigger value="flow">월 흐름</TabsTrigger>
            <TabsTrigger value="levers">줄일 수 있는 돈</TabsTrigger>
          </TabsList>
          {view !== 'flow' && <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-3">
              <SegmentedControl ariaLabel="지출 범위" options={SCOPES} value={spend_scope} onChange={(next) => set('spend_scope', next)} />
              <SegmentedControl ariaLabel="일회성" options={ONE_OFF} value={one_off} onChange={(next) => set('one_off', next)} />
            </div>
            {view === 'category' && <SegmentedControl ariaLabel="비교 기준" options={BASELINES} value={baseline} onChange={(next) => set('baseline', next)} />}
          </div>}
          {basis.period === inProgress && <Notice role="note">{view === 'flow' ? '마감된 달까지만 보입니다.' : view === 'category' ? '아직 끝나지 않은 달입니다. 6개월 중앙값은 같은 날짜까지만 세고, 직전 달은 한 달 전체를 셉니다.' : '아직 끝나지 않은 달입니다. 비교할 때는 지난 달들도 같은 날짜까지만 셉니다.'}</Notice>}
        </div>
        <TabsContent value="category" className={CONTENT}>{view === 'category' && <PageBody><CategoryView basis={basis} baseline={baseline} selected={selected} observed={new Set(periods)} asOf={status.data?.as_of.transaction_as_of ?? null} onSelect={(category) => set('category', category)} /><ReviewItemsCard period={basis.period} /></PageBody>}</TabsContent>
        <TabsContent value="flow" className={CONTENT}>{view === 'flow' && (lastClosed ? <PageBody><MonthlyFlowView closedPeriod={basis.period === inProgress ? lastClosed : basis.period} basis={basis} /></PageBody> : <Panel className="p-5 text-label text-muted-foreground">마감된 달의 자료가 없습니다.</Panel>)}</TabsContent>
        <TabsContent value="levers" className={CONTENT}>{view === 'levers' && <PageBody><LeversView basis={basis} observed={new Set(periods)} /></PageBody>}</TabsContent>
      </PageBody>
    </Tabs>}
  </>
}
