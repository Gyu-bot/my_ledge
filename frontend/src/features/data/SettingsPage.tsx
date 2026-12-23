import { InfoTooltip } from '../../components/ui/info-tooltip'
import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/button'
import { WorkbenchCard as Card } from '../workbench/WorkbenchCard'
import { Field, Select, TextInput } from '../../ds/Field'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { useAnalyticsSettings, usePatchAnalyticsSettings } from '../../hooks/useSettings'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { PageHeader } from '../../shell/PageHeader'
import type { DebtStrategyPreference } from '../../types/settings'
import { SpendingLimitsEditor } from '../settings/SpendingLimitsEditor'
import { IncomeExpectationsEditor } from '../settings/IncomeExpectationsEditor'
import { AnalyticsSettingsEditor } from './AnalyticsSettingsEditor'
import { SourcePolicyEditor } from './SourcePolicyEditor'
import { SelectedInvestmentsPanel } from '../networth/SelectedInvestmentsPanel'

type TargetsDraft = {
  readonly emergency_fund_target_months: string
  readonly savings_rate_target: string
  readonly debt_strategy_preference: '' | DebtStrategyPreference
}

export type SettingsView = 'limits' | 'income' | 'basis' | 'investments'

const HEADERS: Record<SettingsView, { title: string; lead: string }> = {
  limits: { title: '한도와 목표', lead: '직접 정한 한도와 목표입니다. 화면은 기록과 비교만 합니다.' },
  income: { title: '들어올 돈', lead: '월말 추정에 넣을 수입 예상을 직접 정합니다.' },
  basis: { title: '분석 기준', lead: '이상 지출과 비교에 쓰는 기준값입니다.' },
  investments: { title: '투자 출처', lead: '같은 투자가 여러 자료에 있을 때 어느 쪽을 쓸지 정합니다.' },
}

/** 설정의 네 화면. 규칙 화면은 RulesPage가 맡는다. */
export function SettingsPage({ view }: { view: SettingsView }) {
  const header = <PageHeader title={HEADERS[view].title} lead={HEADERS[view].lead} />
  if (view === 'investments') return <>{header}<div className="flex flex-col gap-4"><SourcePolicyEditor /><SelectedInvestmentsPanel /></div></>
  if (view === 'income') return <>{header}<IncomeExpectationsEditor /></>
  return <>{header}<AnalyticsSettingsView view={view} /></>
}

function AnalyticsSettingsView({ view }: { view: 'limits' | 'basis' }) {
  const hasWrite = useWriteAccess()
  const settings = useAnalyticsSettings()
  const patch = usePatchAnalyticsSettings()
  const [draft, setDraft] = useState<TargetsDraft | null>(null)

  const effective = settings.data?.effective.financial_targets
  const defaults = settings.data?.defaults.financial_targets

  useEffect(() => {
    if (!effective || draft) return
    setDraft({
      emergency_fund_target_months: String(effective.emergency_fund_target_months),
      savings_rate_target: effective.savings_rate_target != null ? String(Math.round(effective.savings_rate_target * 100)) : '',
      debt_strategy_preference: effective.debt_strategy_preference ?? '',
    })
  }, [effective, draft])

  async function saveTargets() {
    if (!draft) return
    const months = Number.parseInt(draft.emergency_fund_target_months, 10)
    const savingsPct = draft.savings_rate_target.trim() === '' ? null : Number(draft.savings_rate_target)
    if (!Number.isFinite(months) || months < 1 || months > 120) {
      toast.error('비상금 목표는 1~120개월 사이여야 합니다')
      return
    }
    if (savingsPct != null && (savingsPct < 0 || savingsPct > 100)) {
      toast.error('저축률 목표는 0~100% 사이여야 합니다')
      return
    }
    try {
      await patch.mutateAsync({
        financial_targets: {
          emergency_fund_target_months: months,
          savings_rate_target: savingsPct == null ? null : savingsPct / 100,
          debt_strategy_preference: draft.debt_strategy_preference || null,
        },
      })
      toast.success('재무 목표 저장 완료')
    } catch (error) {
      toast.error('재무 목표 저장 실패', { description: String(error) })
    }
  }

  return (
    <>
      {view === 'limits' && <SpendingLimitsEditor />}
      {settings.isLoading ? <ListSkeleton rows={5} /> :
       settings.error ? <ErrorState onRetry={() => void settings.refetch()} /> :
       draft && settings.data ? (
        view === 'limits' ? <Card
            title="재무 목표"
            className="mt-4"
            meta="재무상태 화면은 부채 상환 전략(대출 정렬)만 읽습니다. 비상금·저축률 목표는 저장만 되며 지금 화면에서는 쓰지 않습니다."
            action={<Button disabled={!hasWrite || patch.isPending} onClick={() => void saveTargets()}>목표 저장</Button>}
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="비상금 목표 (개월)" hint={`기본 ${defaults?.emergency_fund_target_months ?? 3}개월`}>
                <TextInput
                  type="number"
                  min={1}
                  max={120}
                  disabled={!hasWrite}
                  value={draft.emergency_fund_target_months}
                  onChange={(event) => setDraft((current) => current && { ...current, emergency_fund_target_months: event.target.value })}
                />
              </Field>
              <Field label="저축률 목표 (%)" help={<InfoTooltip label="저축률 목표" content="비우면 각 화면의 목표 표기가 숨겨집니다." />}>
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  placeholder="미설정"
                  disabled={!hasWrite}
                  value={draft.savings_rate_target}
                  onChange={(event) => setDraft((current) => current && { ...current, savings_rate_target: event.target.value })}
                />
              </Field>
              <Field label="부채 상환 전략" help={<InfoTooltip label="부채 상환 전략" content="재무상태의 대출 정렬에 반영합니다." />}>
                <Select
                  disabled={!hasWrite}
                  value={draft.debt_strategy_preference}
                  onChange={(event) => setDraft((current) => current && { ...current, debt_strategy_preference: parseDebtStrategy(event.target.value) })}
                >
                  <option value="">미설정 (잔액순)</option>
                  <option value="avalanche">고금리 우선</option>
                  <option value="snowball">소액 우선</option>
                </Select>
              </Field>
            </div>
          </Card> : <AnalyticsSettingsEditor
            analytics={settings.data}
            hasWrite={hasWrite}
            isPending={patch.isPending}
            onSave={async (payload) => {
              try {
                await patch.mutateAsync(payload)
                toast.success('분석 설정 저장 완료')
              } catch (error) {
                toast.error('분석 설정 저장 실패', { description: String(error) })
                throw error
              }
            }}
          />
      ) : null}
    </>
  )
}

function parseDebtStrategy(value: string): '' | DebtStrategyPreference {
  if (value === 'avalanche' || value === 'snowball') return value
  return ''
}
