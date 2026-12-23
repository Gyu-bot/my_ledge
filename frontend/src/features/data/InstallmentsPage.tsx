import { useSearchParams } from 'react-router-dom'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import { PageBody } from '../../ds/layout'
import { PageHeader } from '../../shell/PageHeader'
import { InstallmentCompletedTab } from './InstallmentCompletedTab'
import { InstallmentLinksTab } from './InstallmentLinksTab'
import { InstallmentPlansSection } from './InstallmentPlansSection'
import { InstallmentReviewSection } from './InstallmentReviewSection'
import { readInstallmentTab } from './installmentWorkbenchFilters'

export function InstallmentsPage() {
  const [params, setParams] = useSearchParams()
  const setTab = (tab: string) => setParams((current) => {
    const next = new URLSearchParams(current)
    next.set('tab', tab)
    return next
  }, { replace: true })
  return (
    <>
      <PageHeader title="할부 연결" lead="할부로 산 것을 계획으로 만들고 달마다 나간 거래를 회차에 잇습니다." />
      <Tabs value={readInstallmentTab(params)} onValueChange={setTab} activationMode="manual">
        <TabsList aria-label="할부 보기" className="mb-6">
          <TabsTrigger value="plans">진행 중인 할부</TabsTrigger>
          <TabsTrigger value="links">할부 거래</TabsTrigger>
          <TabsTrigger value="completed">등록하지 않은 할부</TabsTrigger>
        </TabsList>
        <TabsContent value="plans"><PageBody><InstallmentReviewSection /><InstallmentPlansSection /></PageBody></TabsContent>
        <TabsContent value="links"><InstallmentLinksTab /></TabsContent>
        <TabsContent value="completed"><InstallmentCompletedTab /></TabsContent>
      </Tabs>
    </>
  )
}
