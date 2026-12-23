import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/button'
import { Select, TextInput } from '../../ds/Field'
import { Panel, Section } from '../../ds/layout'
import { toast } from '../../ds/toastStore'
import type { AnalyticsSettingsPatchRequest, AnalyticsSettingsResponse, DebtStrategyPreference } from '../../types/settings'
import { writeErrorMessage } from '../analysis/text'
import { SettingField, SettingFoot } from './SettingRow'

type TargetsDraft = {
  readonly months: string
  readonly savings: string
  readonly strategy: '' | DebtStrategyPreference
}

function parseStrategy(value: string): '' | DebtStrategyPreference {
  return value === 'avalanche' || value === 'snowball' ? value : ''
}

/** 재무 목표. 값을 비교에만 쓰며 권하는 값은 없다. */
export function FinancialTargetsForm({ analytics, hasWrite, isPending, onSave }: {
  analytics: AnalyticsSettingsResponse
  hasWrite: boolean
  isPending: boolean
  onSave: (payload: AnalyticsSettingsPatchRequest) => Promise<unknown>
}) {
  const effective = analytics.effective.financial_targets
  const [draft, setDraft] = useState<TargetsDraft | null>(null)

  useEffect(() => {
    setDraft((current) => current ?? {
      months: String(effective.emergency_fund_target_months),
      savings: effective.savings_rate_target != null ? String(Math.round(effective.savings_rate_target * 100)) : '',
      strategy: effective.debt_strategy_preference ?? '',
    })
  }, [effective])

  if (!draft) return null
  const dirty = draft.months !== String(effective.emergency_fund_target_months)
    || draft.savings !== (effective.savings_rate_target != null ? String(Math.round(effective.savings_rate_target * 100)) : '')
    || draft.strategy !== (effective.debt_strategy_preference ?? '')
  const edit = (values: Partial<TargetsDraft>) => setDraft({ ...draft, ...values })

  async function save() {
    if (!draft) return
    const months = Number.parseInt(draft.months, 10)
    const savings = draft.savings.trim() === '' ? null : Number(draft.savings)
    if (!Number.isFinite(months) || months < 1 || months > 120) {
      toast.error('비상금 목표는 1~120개월 사이여야 합니다')
      return
    }
    if (savings != null && (savings < 0 || savings > 100)) {
      toast.error('저축률 목표는 0~100% 사이여야 합니다')
      return
    }
    try {
      await onSave({ financial_targets: { emergency_fund_target_months: months, savings_rate_target: savings == null ? null : savings / 100, debt_strategy_preference: draft.strategy || null } })
      toast.success('재무 목표를 저장했습니다')
    } catch (error) {
      toast.error('재무 목표를 저장하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  return (
    <Section title="재무 목표" description="비교에만 쓰는 값이며 권장값이 아닙니다.">
      <Panel>
        <SettingField label="비상금 목표" unit="개월" description={`현금성 자산으로 몇 달치를 두고 싶은지. 기본값 ${analytics.defaults.financial_targets.emergency_fund_target_months}개월`}>
          <TextInput className="text-right sm:w-36" type="number" min={1} max={120} disabled={!hasWrite} value={draft.months} onChange={(event) => edit({ months: event.target.value })} />
        </SettingField>
        <SettingField label="저축률 목표" unit="%" description="들어온 돈 중 남기고 싶은 비율. 비우면 정하지 않은 것으로 둡니다.">
          <TextInput className="text-right sm:w-36" type="number" min={0} max={100} placeholder="미설정" disabled={!hasWrite} value={draft.savings} onChange={(event) => edit({ savings: event.target.value })} />
        </SettingField>
        <SettingField label="대출 상환 방식" description="자산·부채 화면에서 대출을 늘어놓는 순서에 씁니다.">
          <Select className="sm:w-52" disabled={!hasWrite} value={draft.strategy} onChange={(event) => edit({ strategy: parseStrategy(event.target.value) })}>
            <option value="">정하지 않음 (잔액순)</option>
            <option value="avalanche">이자가 높은 것부터</option>
            <option value="snowball">잔액이 적은 것부터</option>
          </Select>
        </SettingField>
        <SettingFoot note="비상금과 저축률 목표는 저장만 하며 지금 화면에서는 쓰지 않습니다.">
          <Button disabled={!hasWrite || isPending || !dirty} onClick={() => void save()}>목표 저장</Button>
        </SettingFoot>
      </Panel>
    </Section>
  )
}
