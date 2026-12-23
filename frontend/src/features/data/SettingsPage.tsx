import { PageBody, Panel } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { useAnalyticsSettings, usePatchAnalyticsSettings } from '../../hooks/useSettings'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { writeErrorMessage } from '../analysis/text'
import { SelectedInvestmentsPanel } from '../networth/SelectedInvestmentsPanel'
import { FinancialTargetsForm } from '../settings/FinancialTargetsForm'
import { IncomeExpectationsEditor } from '../settings/IncomeExpectationsEditor'
import { SpendingLimitsEditor } from '../settings/SpendingLimitsEditor'
import { AnalyticsSettingsEditor } from './AnalyticsSettingsEditor'
import { SourcePolicyEditor } from './SourcePolicyEditor'

export type SettingsView = 'limits' | 'income' | 'basis' | 'investments'

/** 설정의 네 화면. 규칙 화면은 RulesPage가 맡는다. 구역 제목이 화면 제목을 겸한다. */
export function SettingsPage({ view }: { view: SettingsView }) {
  if (view === 'investments') return <PageBody><SelectedInvestmentsPanel /><SourcePolicyEditor /></PageBody>
  if (view === 'income') return <IncomeExpectationsEditor />
  if (view === 'limits') return <PageBody><SpendingLimitsEditor /><SavedSettings view="limits" /></PageBody>
  return <SavedSettings view="basis" />
}

function SavedSettings({ view }: { view: 'limits' | 'basis' }) {
  const hasWrite = useWriteAccess()
  const settings = useAnalyticsSettings()
  const patch = usePatchAnalyticsSettings()

  if (settings.isLoading) return <Panel className="p-5"><ListSkeleton rows={view === 'limits' ? 5 : 8} /></Panel>
  if (settings.error || !settings.data) return <Panel className="p-5"><ErrorState message="설정을 불러오지 못했습니다" onRetry={() => void settings.refetch()} /></Panel>
  if (view === 'limits') return <FinancialTargetsForm analytics={settings.data} hasWrite={hasWrite} isPending={patch.isPending} onSave={(payload) => patch.mutateAsync(payload)} />
  return (
    <AnalyticsSettingsEditor
      analytics={settings.data}
      hasWrite={hasWrite}
      isPending={patch.isPending}
      onSave={async (payload) => {
        try {
          await patch.mutateAsync(payload)
          toast.success('분석 기준을 저장했습니다')
        } catch (error) {
          toast.error('분석 기준을 저장하지 못했습니다', { description: writeErrorMessage(error) })
          throw error
        }
      }}
    />
  )
}
