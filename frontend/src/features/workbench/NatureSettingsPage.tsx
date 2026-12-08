import { useSearchParams } from 'react-router-dom'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import { useDataStatus } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import { CategoryDefaultsEditor } from './CategoryDefaultsEditor'
import { RecurringCommitmentsEditor } from './RecurringCommitmentsEditor'

type Tab = 'defaults' | 'recurring'

function localToday(): string {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

/** 작업대 · 기본값·정기 지급 — 카테고리 조정 가능성 기본값과 정기 지급 묶음 (2.2). */
export function NatureSettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab: Tab = searchParams.get('tab') === 'recurring' ? 'recurring' : 'defaults'
  const status = useDataStatus()
  // 끝남 여부는 오늘이 아니라 거래 기준일로 본다(기록 분석 원칙).
  const asOf = status.data?.as_of.transaction_as_of ?? localToday()

  return (
    <>
      <PageHeader title="작업대 · 기본값·정기 지급" />
      <Tabs value={tab} activationMode="manual" className="space-y-4" onValueChange={(next) =>
        setSearchParams(() => (next === 'recurring' ? new URLSearchParams({ tab: 'recurring' }) : new URLSearchParams()), { replace: true })}>
        <TabsList aria-label="기본값·정기 지급" className="grid-cols-2">
          <TabsTrigger value="defaults">카테고리 기본값</TabsTrigger>
          <TabsTrigger value="recurring">정기 지급 묶음</TabsTrigger>
        </TabsList>
        <TabsContent value="defaults"><CategoryDefaultsEditor /></TabsContent>
        <TabsContent value="recurring"><RecurringCommitmentsEditor today={asOf} /></TabsContent>
      </Tabs>
    </>
  )
}
