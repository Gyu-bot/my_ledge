import { expectInfoTooltip } from '../expectInfoTooltip'
vi.mock('../../features/settings/SpendingLimitsEditor', () => ({ SpendingLimitsEditor: () => null }))
vi.mock('../../features/networth/SelectedInvestmentsPanel', () => ({ SelectedInvestmentsPanel: () => null }))
vi.mock('../../features/data/SourcePolicyEditor', () => ({ SourcePolicyEditor: () => null }))
vi.mock('../../features/settings/IncomeExpectationsEditor', () => ({ IncomeExpectationsEditor: () => null }))
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsPage, type SettingsView } from '../../features/data/SettingsPage'
import type { AnalyticsSettingsResponse } from '../../types/settings'
import { analyticsSettingsResponse, withEffectiveRatios } from './settingsPageFixtures'

const patchMutate = vi.fn().mockResolvedValue({})
const settingsMock = vi.hoisted(() => ({
  analyticsSettingsResponse: null as AnalyticsSettingsResponse | null,
}))

vi.mock('../../hooks/useSettings', () => ({
  useAnalyticsSettings: () => ({
    data: settingsMock.analyticsSettingsResponse,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  usePatchAnalyticsSettings: () => ({ mutateAsync: patchMutate, isPending: false }),
}))

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => true }))

function renderPage(view: SettingsView = 'basis') {
  return render(<MemoryRouter><SettingsPage view={view} /></MemoryRouter>)
}

function settingsPage() {
  return <MemoryRouter><SettingsPage view="basis" /></MemoryRouter>
}

function getByLabelPrefix(label: string): HTMLElement {
  return screen.getByLabelText((content) => content.startsWith(label), { selector: 'input, select, textarea' })
}

function changeField(label: string, value: string) {
  fireEvent.change(getByLabelPrefix(label), { target: { value } })
}

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name })
}

/** 접어 둔 "지금 화면에서 쓰지 않는 기준"까지 펼친다. */
function openStored() {
  fireEvent.click(screen.getByText('지금 화면에서 쓰지 않는 기준 보기'))
}

describe('SettingsPage', () => {
  beforeEach(() => {
    patchMutate.mockClear()
    settingsMock.analyticsSettingsResponse = analyticsSettingsResponse
  })

  it('서버의 한국어 비교 이름·설명을 표시하고 기준 구간 시작일만 저장한다', async () => {
    settingsMock.analyticsSettingsResponse = {
      ...analyticsSettingsResponse,
      effective: { ...analyticsSettingsResponse.effective, comparison: { baseline_start_date: null } },
      comparison_guide: {
        title: '비교 기준', summary: '마감월과 같은 경과일로 비교합니다.', options: [
          { key: 'baseline_start_date', label: '기준 구간 시작일', description: '비우면 제한 없음', editable: true, value_label: '제한 없음' },
          { key: 'baseline_method', label: '기준 기간', description: '자료 있는 달만 비교', editable: false, value_label: '최근 6개 마감월의 중앙값' },
          { key: 'partial_month_handling', label: '진행 중인 달', description: '비율을 내지 않습니다', editable: false, value_label: '같은 경과일까지의 누적끼리 비교' },
        ],
      },
    }
    renderPage()
    expect(screen.getByText('최근 6개 마감월의 중앙값')).toBeInTheDocument()
    expect(screen.getByText('같은 경과일까지의 누적끼리 비교')).toBeInTheDocument()
    expectInfoTooltip(screen.getByRole('button', { name: '비교 기준 설명' }), '마감월과 같은 경과일로 비교합니다.')
    expectInfoTooltip(screen.getByRole('button', { name: '기준 기간 설명' }), '자료 있는 달만 비교')
    expect(screen.queryByDisplayValue(analyticsSettingsResponse.effective.discretionary_velocity.outlier_policy)).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue(analyticsSettingsResponse.effective.discretionary_velocity.baseline_mode)).not.toBeInTheDocument()
    changeField('기준 구간 시작일', '2026-03-01')
    fireEvent.click(screen.getByRole('button', { name: '기준 저장' }))
    await waitFor(() => expect(patchMutate).toHaveBeenCalledWith({ comparison: { baseline_start_date: '2026-03-01' } }))
  })

  it('effective 값으로 폼을 초기화한다 (4개월 / 50% / avalanche)', () => {
    renderPage('limits')
    expect(getByLabelPrefix('비상금 목표')).toHaveValue(4)
    expect(getByLabelPrefix('저축률 목표')).toHaveValue(50)
    expect(getByLabelPrefix('대출 상환 방식')).toHaveValue('avalanche')
  })

  it('backend가 반환하는 분석 설정을 쓰는 곳에 따라 나눠 모두 보여 준다', () => {
    renderPage()
    openStored()
    for (const name of ['다시 볼 거래', '대출 상환 계산', '저장만 하는 기준', '바꿀 수 없는 기준']) expect(section(name)).toBeInTheDocument()
    const fixed = section('바꿀 수 없는 기준')
    expect(fixed).toHaveTextContent('눈에 띄는 지출')
    expect(fixed).toHaveTextContent('100,000원 이상 차이')
    expect(fixed).toHaveTextContent('100건이 넘으면 언제나 확인')
    expect(within(fixed).queryByRole('checkbox')).not.toBeInTheDocument()
    expect(within(fixed).queryByRole('spinbutton')).not.toBeInTheDocument()
  })

  it('T013 남은 분석 설정 섹션마다 편집 컨트롤을 제공한다', () => {
    renderPage()
    expect(getByLabelPrefix('큰 구매로 볼 금액')).toHaveValue(100000)
    expect(getByLabelPrefix('다시 볼 가장 적은 금액')).toHaveValue(100000)
    expect(getByLabelPrefix('처음 보는 거래처로 볼 기간')).toHaveValue(6)
    expect(getByLabelPrefix('거래처 지출이 늘었다고 볼 비율')).toHaveValue(200)
    expect(getByLabelPrefix('조정 가능 지출이 늘었다고 볼 비율')).toHaveValue(150)
    expect(getByLabelPrefix('다시 보여 줄 간격')).toHaveValue(14)
    expect(getByLabelPrefix('올리기 시작할 단계')).toHaveValue('warning')
    expect(screen.getByRole('checkbox', { name: '큰 구매' })).toBeChecked()

    expect(getByLabelPrefix('속도를 비교할 기간')).toHaveValue(6)
    expect(getByLabelPrefix('빠르다고 볼 비율')).toHaveValue(120)
    expect(getByLabelPrefix('매우 빠르다고 볼 비율')).toHaveValue(150)
    expect(getByLabelPrefix('분류된 지출의 최소 비율')).toHaveValue(70)
    for (const label of ['올리지 않을 카테고리', '올리지 않을 거래처', '속도에서 뺄 카테고리', '속도에서 뺄 거래처']) expect(getByLabelPrefix(label)).toBeInTheDocument()

    expect(screen.getByRole('checkbox', { name: '바로 쓸 수 있음' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '며칠이면 됨' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: '현금에 가까운 자산 함께 보기' })).toBeChecked()
    expect(getByLabelPrefix('월 상환액을 낼 기간')).toHaveValue(6)
    expect(getByLabelPrefix('월 상환액에 필요한 기록')).toHaveValue(2)
    expect(screen.getByRole('checkbox', { name: '월 상환액은 사람이 확인' })).toBeChecked()
  })

  it('설명과 기본값을 항목마다 도움말로 보여 주고, 사람이 정한 값이면 그렇게 적는다', () => {
    settingsMock.analyticsSettingsResponse = {
      ...analyticsSettingsResponse,
      saved: { ...analyticsSettingsResponse.saved, purchase_gate: { ...analyticsSettingsResponse.saved.purchase_gate, large_purchase_threshold: 100000 } },
    }
    renderPage()
    openStored()
    expect(getByLabelPrefix('큰 구매로 볼 금액')).toHaveAccessibleDescription('한 번에 이만큼 쓰면 올립니다. 기본값 100,000원, 직접 정함 원')
    expect(getByLabelPrefix('다시 볼 가장 적은 금액')).toHaveAccessibleDescription('이보다 적은 거래는 다른 이유가 있어도 올리지 않습니다. 기본값 100,000원 원')
    expectInfoTooltip(screen.getByRole('button', { name: '올릴 이유 설명' }), '고른 이유에 맞는 거래만 올립니다. 기본값 모두')
    expectInfoTooltip(screen.getByRole('button', { name: '비상금으로 셀 자산 설명' }), '자산마다 정한 값이 실제 계산에 쓰입니다. 기본값 바로 쓸 수 있음')
    expectInfoTooltip(screen.getByRole('button', { name: '현금에 가까운 자산 함께 보기 설명' }), '비상금 옆에 따로 보여 줄지. 기본값 켬')
  })

  it('소수 퍼센트 표시값을 그대로 저장하면 spurious analytics PATCH를 만들지 않는다', async () => {
    settingsMock.analyticsSettingsResponse = withEffectiveRatios({
      recurring_dry_run: { max_amount_cv: 0.1234, minimum_confidence: 0.8765 },
      purchase_gate: { merchant_spike_ratio: 1.2345, discretionary_spike_ratio: 1.5555 },
      discretionary_velocity: { warning_velocity_ratio: 1.2345, high_velocity_ratio: 1.5555, minimum_classification_coverage: 0.7654 },
    })
    renderPage()

    expect(getByLabelPrefix('거래처 지출이 늘었다고 볼 비율')).toHaveValue(123.45)
    expect(getByLabelPrefix('조정 가능 지출이 늘었다고 볼 비율')).toHaveValue(155.55)

    fireEvent.click(screen.getByRole('button', { name: '기준 저장' }))

    await waitFor(() => {
      expect(patchMutate).not.toHaveBeenCalled()
    })
  })

  it('저장 시 % → 비율 변환하여 PATCH한다', async () => {
    renderPage('limits')
    expect(screen.getByRole('button', { name: '목표 저장' })).toBeDisabled()
    changeField('비상금 목표', '5')
    fireEvent.click(screen.getByRole('button', { name: '목표 저장' }))
    await waitFor(() => {
      expect(patchMutate).toHaveBeenCalledWith({
        financial_targets: { emergency_fund_target_months: 5, savings_rate_target: 0.5, debt_strategy_preference: 'avalanche' },
      })
    })
  })

  it('T013 분석 설정 저장 payload가 모든 편집 섹션과 퍼센트 변환을 포함한다', async () => {
    renderPage()
    changeField('큰 구매로 볼 금액', '250000')
    changeField('다시 볼 가장 적은 금액', '30000')
    changeField('처음 보는 거래처로 볼 기간', '8')
    changeField('거래처 지출이 늘었다고 볼 비율', '250')
    changeField('조정 가능 지출이 늘었다고 볼 비율', '175')
    changeField('다시 보여 줄 간격', '30')
    changeField('올리기 시작할 단계', 'high')
    fireEvent.click(screen.getByRole('checkbox', { name: '처음 보는 거래처' }))
    changeField('올리지 않을 카테고리', '여행, 쇼핑')
    changeField('올리지 않을 거래처', '면세점, 백화점')
    changeField('속도를 비교할 기간', '4')
    changeField('빠르다고 볼 비율', '130')
    changeField('매우 빠르다고 볼 비율', '180')
    changeField('분류된 지출의 최소 비율', '80')
    changeField('속도에서 뺄 카테고리', '식비, 여가')
    changeField('속도에서 뺄 거래처', '쿠팡')
    fireEvent.click(screen.getByRole('checkbox', { name: '며칠이면 됨' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '현금에 가까운 자산 함께 보기' }))
    changeField('월 상환액을 낼 기간', '12')
    changeField('월 상환액에 필요한 기록', '4')
    fireEvent.click(screen.getByRole('checkbox', { name: '월 상환액은 사람이 확인' }))
    fireEvent.click(screen.getByRole('button', { name: '기준 저장' }))

    await waitFor(() => {
      expect(patchMutate).toHaveBeenCalledWith({
        purchase_gate: {
          large_purchase_threshold: 250000,
          min_candidate_amount: 30000,
          new_merchant_lookback_months: 8,
          merchant_spike_ratio: 2.5,
          discretionary_spike_ratio: 1.75,
          review_cooldown_days: 30,
          candidate_risk_threshold: 'high',
          enabled_candidate_types: ['large_oneoff', 'merchant_spike', 'discretionary_spike'],
          excluded_category_names: ['여행', '쇼핑'],
          excluded_merchants: ['면세점', '백화점'],
        },
        discretionary_velocity: {
          baseline_months: 4,
          warning_velocity_ratio: 1.3,
          high_velocity_ratio: 1.8,
          minimum_classification_coverage: 0.8,
          excluded_category_names: ['식비', '여가'],
          excluded_merchants: ['쿠팡'],
        },
        asset_liability_health: {
          emergency_fund_included_tiers: ['immediate', 'near_liquid'],
          show_near_liquid_as_secondary: false,
          monthly_payment_estimate_lookback_months: 12,
          monthly_payment_min_observations: 4,
          debt_payment_confidence_requires_user_confirmation: false,
        },
      })
    })
  })

  it('잘못된 퍼센트와 음수 금액은 검증 오류를 보이고 PATCH하지 않는다', async () => {
    renderPage()
    fireEvent.change(getByLabelPrefix('분류된 지출의 최소 비율'), { target: { value: '101' } })
    fireEvent.change(getByLabelPrefix('다시 볼 가장 적은 금액'), { target: { value: '-1' } })
    fireEvent.click(screen.getByRole('button', { name: '기준 저장' }))

    await waitFor(() => {
      expect(screen.getByText('분류된 지출의 최소 비율은 0~100% 사이여야 합니다')).toBeInTheDocument()
      expect(screen.getByText('다시 볼 가장 적은 금액은 0원 이상이어야 합니다')).toBeInTheDocument()
    })
    expect(patchMutate).not.toHaveBeenCalled()
  })

  it('빈 필수 숫자 분석 설정은 검증 오류를 보이고 PATCH하지 않는다', async () => {
    renderPage()
    fireEvent.change(getByLabelPrefix('다시 보여 줄 간격'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '기준 저장' }))

    await waitFor(() => {
      expect(screen.getByText('다시 보여 줄 간격은 숫자여야 합니다')).toBeInTheDocument()
    })
    expect(patchMutate).not.toHaveBeenCalled()
  })

  it('분석 설정 편집 중 background refetch가 들어와도 dirty draft를 덮어쓰지 않는다', () => {
    const view = render(settingsPage())
    fireEvent.change(getByLabelPrefix('큰 구매로 볼 금액'), { target: { value: '250000' } })

    settingsMock.analyticsSettingsResponse = {
      ...analyticsSettingsResponse,
      effective: {
        ...analyticsSettingsResponse.effective,
        purchase_gate: {
          ...analyticsSettingsResponse.effective.purchase_gate,
          min_candidate_amount: 90000,
        },
      },
    }
    view.rerender(settingsPage())

    expect(getByLabelPrefix('큰 구매로 볼 금액')).toHaveValue(250000)
  })
})
