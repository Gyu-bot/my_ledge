import { expectInfoTooltip } from '../expectInfoTooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AssetMetaPage } from '../../features/data/AssetMetaPage'

const state = vi.hoisted(() => ({ tier: null as string | null, cash: null as boolean | null, patch: vi.fn() }))
vi.mock('../../hooks/useSourcePolicy', () => ({ useSelectedInvestments: () => ({ data: undefined }) }))
vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => true }))
vi.mock('../../hooks/useAssets', () => ({
  useAssetSnapshots: () => ({ data: {
    items: [
      { snapshot_date: '2026-06-01', asset_total: '100', liability_total: '0', net_worth: '100' },
      { snapshot_date: '2026-06-05', asset_total: '0', liability_total: '70', net_worth: '-70' },
    ],
    asset_items: [{ id: 1, snapshot_date: '2026-06-01', side: 'asset', category: '예금', product_name: '테스트 통장', amount: '100', liquidity_tier: state.tier, is_cash_equivalent: state.cash,
      cash_equivalent_effective: state.cash ?? true, cash_equivalent_basis: state.cash == null ? 'asset_category' : 'manual' }],
  }, isLoading: false, error: null }),
  usePatchTossGroupLiquidity: () => ({ isPending: false }),
  usePatchAssetLiquidity: () => ({ mutateAsync: state.patch, isPending: false }),
}))

describe('AssetMetaPage', () => {
  beforeEach(() => { state.tier = null; state.cash = null; state.patch.mockReset().mockResolvedValue({}) })

  it.each([['cash', 'immediate'], ['cash_equivalent', 'immediate'], ['locked', 'illiquid'], ['unknown', '']])(
    '이전 등급 %s를 표시하고 현금성만 변경하면 원래 등급을 보존한다', async (tier, expected) => {
      state.tier = tier
      render(<MemoryRouter><AssetMetaPage /></MemoryRouter>)
      expect(screen.getByLabelText('테스트 통장 유동성 등급')).toHaveValue(expected)
      expect(screen.getByText(new RegExp('1개 자산 · 유동성 미지정 ' + (expected ? 0 : 1) + '개'))).toBeVisible()
      fireEvent.change(screen.getByLabelText('테스트 통장 현금성'), { target: { value: 'exclude' } })
      fireEvent.click(screen.getByRole('button', { name: '저장' }))
      await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { is_cash_equivalent: false } }))
    },
  )

  it('등급이 비어도 자동 판단 근거를 표시하고 유동성만 바꾸면 현금성은 보내지 않는다', async () => {
    render(<MemoryRouter><AssetMetaPage /></MemoryRouter>)
    expect(screen.getByText('기준일 2026-06-01')).toBeVisible()
    expect(screen.getByText('1개 자산 · 유동성 미지정 1개 · 현금성 판단 보류 0개')).toBeVisible()
    expect(screen.getByText('현금성 자동 포함 · 자산 종류')).toBeVisible()
    expect(screen.queryByText('현금성 미지정')).toBeNull()
    expectInfoTooltip(screen.getByRole('button', { name: '자산 유동성 설정 설명' }), '최신 자산 스냅샷 기준')
    expect(screen.getByLabelText('테스트 통장 현금성')).toHaveValue('automatic')
    fireEvent.change(screen.getByLabelText('테스트 통장 유동성 등급'), { target: { value: 'immediate' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { liquidity_tier: 'immediate' } }))
    expect(document.body.textContent).not.toContain('원원')
  })

  it.each([['include', true], ['exclude', false]] as const)('명시적 %s 변경만 전송한다', async (mode, value) => {
    render(<MemoryRouter><AssetMetaPage /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText('테스트 통장 현금성'), { target: { value: mode } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { is_cash_equivalent: value } }))
  })

  it('명시적 제외를 자동으로 되돌릴 때만 null을 보낸다', async () => {
    state.cash = false
    render(<MemoryRouter><AssetMetaPage /></MemoryRouter>)
    expect(screen.getByText('현금성 제외 · 직접 지정')).toBeVisible()
    expect(screen.getByLabelText('테스트 통장 현금성')).toHaveValue('exclude')
    fireEvent.change(screen.getByLabelText('테스트 통장 현금성'), { target: { value: 'automatic' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { is_cash_equivalent: null } }))
  })
  it('현금성을 자동으로 원복하면 저장을 끄고 유동성 변경만 남으면 그것만 저장한다', async () => {
    render(<MemoryRouter><AssetMetaPage /></MemoryRouter>)
    const cash = screen.getByLabelText('테스트 통장 현금성')
    const save = screen.getByRole('button', { name: '저장' })
    expect(save).toBeDisabled()
    fireEvent.change(cash, { target: { value: 'include' } })
    expect(save).toBeEnabled()
    fireEvent.change(cash, { target: { value: 'automatic' } })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('테스트 통장 유동성 등급'), { target: { value: 'near_liquid' } })
    fireEvent.change(cash, { target: { value: 'exclude' } })
    fireEvent.change(cash, { target: { value: 'automatic' } })
    fireEvent.click(save)
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { liquidity_tier: 'near_liquid' } }))
  })

})
