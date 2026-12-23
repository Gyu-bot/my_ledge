import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { Button } from '../../components/ui/button'
import { Select, TextInput } from '../../ds/Field'
import { Notice, PageBody, Panel, Section } from '../../ds/layout'
import { toast } from '../../ds/toastStore'
import type { AnalyticsSettingsPatchRequest, AnalyticsSettingsResponse, PurchaseGateCandidateType } from '../../types/settings'
import { SettingCheck, SettingField, SettingRow } from '../settings/SettingRow'
import {
  CANDIDATE_LABELS,
  CANDIDATE_TYPES,
  buildAnalyticsPatch,
  formatList,
  formatNumber,
  formatRatio,
  toAnalyticsDraft,
  type AnalyticsDraft,
} from './analyticsSettingsDraft'

type AnalyticsSettingsEditorProps = {
  readonly analytics: AnalyticsSettingsResponse
  readonly hasWrite: boolean
  readonly isPending: boolean
  readonly onSave: (payload: AnalyticsSettingsPatchRequest) => Promise<void>
}

const STAGES: Record<string, string> = { watch: '관찰', warning: '주의', high: '높음' }
const TIERS: Record<string, string> = { immediate: '바로 쓸 수 있음', near_liquid: '며칠이면 됨', illiquid: '오래 걸림' }

/** 설명 뒤에 기본값과, 사람이 정한 값인지를 붙인다. */
function described<T>(text: string, defaults: T, saved: T | null, format: (value: T) => string): string {
  return `${text} 기본값 ${format(defaults)}${saved == null ? '' : ', 직접 정함'}`
}
const listText = (values: readonly string[]) => (values.length === 0 ? '없음' : values.join(', '))
const onText = (value: boolean) => (value ? '켬' : '끔')

export function AnalyticsSettingsEditor({ analytics, hasWrite, isPending, onSave }: AnalyticsSettingsEditorProps) {
  const [draft, setDraft] = useState<AnalyticsDraft>(() => toAnalyticsDraft(analytics.effective))
  const [baselineStart, setBaselineStart] = useState(analytics.effective.comparison?.baseline_start_date ?? '')
  const [isDirty, setIsDirty] = useState(false)
  const [validationErrors, setValidationErrors] = useState<readonly string[]>([])
  const setDirtyDraft: Dispatch<SetStateAction<AnalyticsDraft>> = (value) => {
    setIsDirty(true)
    setDraft(value)
  }

  useEffect(() => {
    if (!isDirty) {
      setDraft(toAnalyticsDraft(analytics.effective))
      setBaselineStart(analytics.effective.comparison?.baseline_start_date ?? '')
    }
  }, [analytics.effective, isDirty])

  async function saveAnalytics() {
    const errors: string[] = []
    const basePayload = buildAnalyticsPatch(draft, analytics.effective, errors)
    const payload: AnalyticsSettingsPatchRequest = baselineStart !== (analytics.effective.comparison?.baseline_start_date ?? '')
      ? { ...basePayload, comparison: { baseline_start_date: baselineStart || null } }
      : basePayload
    setValidationErrors(errors)
    if (errors.length > 0) {
      toast.error('입력한 값을 확인해 주세요')
      return
    }
    if (Object.keys(payload).length === 0) {
      setIsDirty(false)
      toast.success('바뀐 값이 없습니다')
      return
    }
    try {
      await onSave(payload)
    } catch (error) {
      if (error instanceof Error) return
      throw error
    }
    setIsDirty(false)
  }

  const { defaults, saved, effective } = analytics
  const purchase = draft.purchase_gate
  const velocity = draft.discretionary_velocity
  const asset = draft.asset_liability_health
  const guide = analytics.comparison_guide
  const anomalies = effective.spending_anomalies
  const bulk = effective.bulk_operations
  const tiers = asset.emergency_fund_included_tiers.split(',').map((tier) => tier.trim()).filter(Boolean)
  const won = (value: number) => `${formatNumber(value)}원`
  const months = (value: number) => `${formatNumber(value)}개월`

  function toggleTier(tier: string, checked: boolean) {
    const known = Object.keys(TIERS)
    const next = checked ? [...tiers, tier] : tiers.filter((value) => value !== tier)
    updateAsset(setDirtyDraft, { emergency_fund_included_tiers: formatList([...known.filter((value) => next.includes(value)), ...next.filter((value) => !known.includes(value))]) })
  }

  return (
    <PageBody>
      {validationErrors.length > 0 ? <Notice role="alert">{validationErrors.map((message) => <div key={message}>{message}</div>)}</Notice> : null}
      {guide ? (
        <Section title={guide.title} description={guide.summary}>
          <Panel>
            {guide.options.map((option) => (option.key === 'baseline_start_date' && option.editable ? (
              <SettingField key={option.key} label={option.label} description={option.description}>
                <TextInput className="sm:w-44" type="date" disabled={!hasWrite} value={baselineStart} onChange={(event) => { setBaselineStart(event.target.value); setIsDirty(true) }} />
              </SettingField>
            ) : (
              <SettingRow key={option.key} title={option.label} description={option.description}><p className="text-label sm:max-w-60 sm:text-right">{option.value_label}</p></SettingRow>
            )))}
          </Panel>
        </Section>
      ) : null}

      <Section title="다시 볼 거래" description="지출 분석의 ‘다시 볼 거래’에 올리는 기준입니다.">
        <Panel>
          <SettingField label="큰 구매로 볼 금액" unit="원" description={described('한 번에 이만큼 쓰면 올립니다.', defaults.purchase_gate.large_purchase_threshold, saved.purchase_gate.large_purchase_threshold, won)}><TextInput className="text-right sm:w-36" type="number" min={0} disabled={!hasWrite} value={purchase.large_purchase_threshold} onChange={(event) => updatePurchase(setDirtyDraft, { large_purchase_threshold: event.target.value })} /></SettingField>
          <SettingField label="다시 볼 가장 적은 금액" unit="원" description={described('이보다 적은 거래는 다른 이유가 있어도 올리지 않습니다.', defaults.purchase_gate.min_candidate_amount, saved.purchase_gate.min_candidate_amount, won)}><TextInput className="text-right sm:w-36" type="number" min={0} disabled={!hasWrite} value={purchase.min_candidate_amount} onChange={(event) => updatePurchase(setDirtyDraft, { min_candidate_amount: event.target.value })} /></SettingField>
          <SettingField label="거래처 지출이 늘었다고 볼 비율" unit="%" description={described('같은 거래처의 평소 지출을 100%로 봅니다.', defaults.purchase_gate.merchant_spike_ratio, saved.purchase_gate.merchant_spike_ratio, formatRatio)}><TextInput className="text-right sm:w-36" type="number" min={0} disabled={!hasWrite} value={purchase.merchant_spike_ratio} onChange={(event) => updatePurchase(setDirtyDraft, { merchant_spike_ratio: event.target.value })} /></SettingField>
          <SettingField label="조정 가능 지출이 늘었다고 볼 비율" unit="%" description={described('같은 카테고리의 평소 조정 가능 지출을 100%로 봅니다.', defaults.purchase_gate.discretionary_spike_ratio, saved.purchase_gate.discretionary_spike_ratio, formatRatio)}><TextInput className="text-right sm:w-36" type="number" min={0} disabled={!hasWrite} value={purchase.discretionary_spike_ratio} onChange={(event) => updatePurchase(setDirtyDraft, { discretionary_spike_ratio: event.target.value })} /></SettingField>
          <SettingRow title="올릴 이유" description={described('고른 이유에 맞는 거래만 올립니다.', defaults.purchase_gate.enabled_candidate_types, saved.purchase_gate.enabled_candidate_types, (values) => (values.length === CANDIDATE_TYPES.length ? '모두' : listText(values.map((value) => CANDIDATE_LABELS[value]))))}>
            <div role="group" aria-label="올릴 이유" className="grid gap-x-4 sm:grid-cols-2">
              {CANDIDATE_TYPES.map((candidate) => <SettingCheck key={candidate} disabled={!hasWrite} checked={purchase.enabled_candidate_types.includes(candidate)} label={CANDIDATE_LABELS[candidate]} onChange={(checked) => toggleCandidate(setDirtyDraft, candidate, checked)} />)}
            </div>
          </SettingRow>
          <SettingField label="올리지 않을 카테고리" description={described('쉼표로 나눠 적습니다.', defaults.purchase_gate.excluded_category_names, saved.purchase_gate.excluded_category_names, listText)}><TextInput className="sm:w-64" disabled={!hasWrite} value={purchase.excluded_category_names} onChange={(event) => updatePurchase(setDirtyDraft, { excluded_category_names: event.target.value })} /></SettingField>
          <SettingField label="올리지 않을 거래처" description={described('쉼표로 나눠 적습니다.', defaults.purchase_gate.excluded_merchants, saved.purchase_gate.excluded_merchants, listText)}><TextInput className="sm:w-64" disabled={!hasWrite} value={purchase.excluded_merchants} onChange={(event) => updatePurchase(setDirtyDraft, { excluded_merchants: event.target.value })} /></SettingField>
        </Panel>
      </Section>

      <Section title="대출 상환 계산" description="대출 연결에서 기록으로 월 상환액을 낼 때 씁니다.">
        <Panel>
          <SettingField label="월 상환액을 낼 기간" unit="개월" description={described('최근 몇 달의 상환 거래를 볼지.', defaults.asset_liability_health.monthly_payment_estimate_lookback_months, saved.asset_liability_health.monthly_payment_estimate_lookback_months, months)}><TextInput className="text-right sm:w-36" type="number" min={1} max={24} disabled={!hasWrite} value={asset.monthly_payment_estimate_lookback_months} onChange={(event) => updateAsset(setDirtyDraft, { monthly_payment_estimate_lookback_months: event.target.value })} /></SettingField>
          <SettingField label="월 상환액에 필요한 기록" unit="개월" description={described('상환 기록이 이만큼 있어야 금액을 냅니다.', defaults.asset_liability_health.monthly_payment_min_observations, saved.asset_liability_health.monthly_payment_min_observations, months)}><TextInput className="text-right sm:w-36" type="number" min={1} disabled={!hasWrite} value={asset.monthly_payment_min_observations} onChange={(event) => updateAsset(setDirtyDraft, { monthly_payment_min_observations: event.target.value })} /></SettingField>
        </Panel>
      </Section>

      <details className="min-w-0">
        <summary className="cursor-pointer text-label font-medium">지금 화면에서 쓰지 않는 기준 보기</summary>
        <div className="mt-3.5"><Section title="저장만 하는 기준" description="저장해 두지만 지금은 어느 화면의 계산에도 쓰지 않습니다.">
          <Panel>
            <SettingField label="처음 보는 거래처로 볼 기간" unit="개월" description={described('화면은 이 값 대신 위의 비교 기준 기간을 씁니다.', defaults.purchase_gate.new_merchant_lookback_months, saved.purchase_gate.new_merchant_lookback_months, months)}><TextInput className="text-right sm:w-36" type="number" min={1} max={24} disabled={!hasWrite} value={purchase.new_merchant_lookback_months} onChange={(event) => updatePurchase(setDirtyDraft, { new_merchant_lookback_months: event.target.value })} /></SettingField>
            <SettingField label="다시 보여 줄 간격" unit="일" description={described('이미 본 거래를 다시 보여 주기까지의 날 수.', defaults.purchase_gate.review_cooldown_days, saved.purchase_gate.review_cooldown_days, (value) => `${value}일`)}><TextInput className="text-right sm:w-36" type="number" min={0} max={365} disabled={!hasWrite} value={purchase.review_cooldown_days} onChange={(event) => updatePurchase(setDirtyDraft, { review_cooldown_days: event.target.value })} /></SettingField>
            <SettingField label="올리기 시작할 단계" description={described('어느 단계부터 다시 볼지.', defaults.purchase_gate.candidate_risk_threshold, saved.purchase_gate.candidate_risk_threshold, (value) => STAGES[value] ?? value)}>
              <Select className="sm:w-36" disabled={!hasWrite} value={purchase.candidate_risk_threshold} onChange={(event) => updatePurchase(setDirtyDraft, { candidate_risk_threshold: event.target.value })}>
                {Object.entries(STAGES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </SettingField>
            <SettingField label="속도를 비교할 기간" unit="개월" description={described('조정 가능 지출의 속도를 견줄 지난 달 수.', defaults.discretionary_velocity.baseline_months, saved.discretionary_velocity.baseline_months, months)}><TextInput className="text-right sm:w-36" type="number" min={1} max={12} disabled={!hasWrite} value={velocity.baseline_months} onChange={(event) => updateVelocity(setDirtyDraft, { baseline_months: event.target.value })} /></SettingField>
            <SettingField label="빠르다고 볼 비율" unit="%" description={described('평소 속도를 100%로 봅니다.', defaults.discretionary_velocity.warning_velocity_ratio, saved.discretionary_velocity.warning_velocity_ratio, formatRatio)}><TextInput className="text-right sm:w-36" type="number" min={0} disabled={!hasWrite} value={velocity.warning_velocity_ratio} onChange={(event) => updateVelocity(setDirtyDraft, { warning_velocity_ratio: event.target.value })} /></SettingField>
            <SettingField label="매우 빠르다고 볼 비율" unit="%" description={described('평소 속도를 100%로 봅니다.', defaults.discretionary_velocity.high_velocity_ratio, saved.discretionary_velocity.high_velocity_ratio, formatRatio)}><TextInput className="text-right sm:w-36" type="number" min={0} disabled={!hasWrite} value={velocity.high_velocity_ratio} onChange={(event) => updateVelocity(setDirtyDraft, { high_velocity_ratio: event.target.value })} /></SettingField>
            <SettingField label="분류된 지출의 최소 비율" unit="%" description={described('분류가 이보다 적은 달은 속도를 믿기 어렵다고 봅니다.', defaults.discretionary_velocity.minimum_classification_coverage, saved.discretionary_velocity.minimum_classification_coverage, formatRatio)}><TextInput className="text-right sm:w-36" type="number" min={0} max={100} disabled={!hasWrite} value={velocity.minimum_classification_coverage} onChange={(event) => updateVelocity(setDirtyDraft, { minimum_classification_coverage: event.target.value })} /></SettingField>
            <SettingField label="속도에서 뺄 카테고리" description={described('쉼표로 나눠 적습니다.', defaults.discretionary_velocity.excluded_category_names, saved.discretionary_velocity.excluded_category_names, listText)}><TextInput className="sm:w-64" disabled={!hasWrite} value={velocity.excluded_category_names} onChange={(event) => updateVelocity(setDirtyDraft, { excluded_category_names: event.target.value })} /></SettingField>
            <SettingField label="속도에서 뺄 거래처" description={described('쉼표로 나눠 적습니다.', defaults.discretionary_velocity.excluded_merchants, saved.discretionary_velocity.excluded_merchants, listText)}><TextInput className="sm:w-64" disabled={!hasWrite} value={velocity.excluded_merchants} onChange={(event) => updateVelocity(setDirtyDraft, { excluded_merchants: event.target.value })} /></SettingField>
            <SettingRow title="비상금으로 셀 자산" description={described('자산마다 정한 값이 실제 계산에 쓰입니다.', defaults.asset_liability_health.emergency_fund_included_tiers, saved.asset_liability_health.emergency_fund_included_tiers, (values) => listText(values.map((value) => TIERS[value] ?? value)))}>
              <div role="group" aria-label="비상금으로 셀 자산" className="flex flex-wrap gap-x-4">
                {[...Object.keys(TIERS), ...tiers.filter((tier) => !TIERS[tier])].map((tier) => <SettingCheck key={tier} disabled={!hasWrite} label={TIERS[tier] ?? tier} checked={tiers.includes(tier)} onChange={(checked) => toggleTier(tier, checked)} />)}
              </div>
            </SettingRow>
            <SettingRow title="현금에 가까운 자산 함께 보기" description={described('비상금 옆에 따로 보여 줄지.', defaults.asset_liability_health.show_near_liquid_as_secondary, saved.asset_liability_health.show_near_liquid_as_secondary, onText)}>
              <SettingCheck label="보여 줌" name="현금에 가까운 자산 함께 보기" disabled={!hasWrite} checked={asset.show_near_liquid_as_secondary} onChange={(checked) => updateAsset(setDirtyDraft, { show_near_liquid_as_secondary: checked })} />
            </SettingRow>
            <SettingRow title="월 상환액은 사람이 확인" description={described('기록으로 낸 상환액을 사람이 확인해야 확정으로 볼지.', defaults.asset_liability_health.debt_payment_confidence_requires_user_confirmation, saved.asset_liability_health.debt_payment_confidence_requires_user_confirmation, onText)}>
              <SettingCheck label="확인 필요" name="월 상환액은 사람이 확인" disabled={!hasWrite} checked={asset.debt_payment_confidence_requires_user_confirmation} onChange={(checked) => updateAsset(setDirtyDraft, { debt_payment_confidence_requires_user_confirmation: checked })} />
            </SettingRow>
          </Panel>
        </Section></div>
      </details>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 rounded-lg border border-ui-border bg-card px-4 py-3 md:px-[18px]">
        <p className="mr-auto text-caption text-muted-foreground">{!hasWrite ? '읽기만 할 수 있습니다. 바꾸려면 쓰기 권한이 필요합니다.' : isDirty ? '아직 저장하지 않은 변경이 있습니다.' : '바꾼 값이 없습니다.'}</p>
        <Button disabled={!hasWrite || isPending || !isDirty} onClick={() => void saveAnalytics()}>기준 저장</Button>
      </div>

      <Section title="바꿀 수 없는 기준">
        <Panel>
          <SettingRow title="눈에 띄는 지출" description="카테고리의 한 달 지출을 평소와 견줍니다."><p className="tnum text-label text-muted-foreground sm:text-right">비교 기준보다 {formatRatio(anomalies.anomaly_threshold)} 이상, {won(anomalies.min_delta_amount)} 이상 차이</p></SettingRow>
          <SettingRow title="거래 여러 건 고치기" description="거래 원장에서 여러 건을 한꺼번에 고칠 때입니다."><p className="tnum text-label text-muted-foreground sm:text-right">미리보기 {onText(bulk.require_preview)}, 확인 {onText(bulk.require_confirmation)}, 지운 뒤 되돌리기 {onText(bulk.show_undo_after_delete)}, {formatNumber(bulk.max_bulk_rows_without_extra_confirmation)}건이 넘으면 언제나 확인</p></SettingRow>
        </Panel>
      </Section>
    </PageBody>
  )
}

function updatePurchase(setter: Dispatch<SetStateAction<AnalyticsDraft>>, patch: Partial<AnalyticsDraft['purchase_gate']>) {
  setter((current) => ({ ...current, purchase_gate: { ...current.purchase_gate, ...patch } }))
}

function updateVelocity(setter: Dispatch<SetStateAction<AnalyticsDraft>>, patch: Partial<AnalyticsDraft['discretionary_velocity']>) {
  setter((current) => ({ ...current, discretionary_velocity: { ...current.discretionary_velocity, ...patch } }))
}

function updateAsset(setter: Dispatch<SetStateAction<AnalyticsDraft>>, patch: Partial<AnalyticsDraft['asset_liability_health']>) {
  setter((current) => ({ ...current, asset_liability_health: { ...current.asset_liability_health, ...patch } }))
}

function toggleCandidate(setter: Dispatch<SetStateAction<AnalyticsDraft>>, candidate: PurchaseGateCandidateType, checked: boolean) {
  setter((current) => ({
    ...current,
    purchase_gate: {
      ...current.purchase_gate,
      enabled_candidate_types: checked
        ? CANDIDATE_TYPES.filter((value) => value === candidate || current.purchase_gate.enabled_candidate_types.includes(value))
        : current.purchase_gate.enabled_candidate_types.filter((value) => value !== candidate),
    },
  }))
}
