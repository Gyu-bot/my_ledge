import { expectInfoTooltip } from '../expectInfoTooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AssetMetaPage } from '../../features/data/AssetMetaPage'

const state = vi.hoisted(() => ({ tier: null as string | null, cash: null as boolean | null, undecided: false, patch: vi.fn() }))
vi.mock('../../hooks/useSourcePolicy', () => ({ useSelectedInvestments: () => ({ data: undefined }) }))
vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => true }))
vi.mock('../../hooks/useAssets', () => ({
  useAssetSnapshots: () => ({ data: {
    items: [
      { snapshot_date: '2026-06-01', asset_total: '100', liability_total: '0', net_worth: '100' },
      { snapshot_date: '2026-06-05', asset_total: '0', liability_total: '70', net_worth: '-70' },
    ],
    asset_items: [{ id: 1, snapshot_date: '2026-06-01', side: 'asset', category: '예금', product_name: '테스트 통장', amount: '100', liquidity_tier: state.tier, is_cash_equivalent: state.cash,
      cash_equivalent_effective: state.undecided ? null : state.cash ?? true, cash_equivalent_basis: state.undecided ? 'unknown' : state.cash == null ? 'asset_category' : 'manual' }],
  }, isLoading: false, error: null }),
  useLoanSummary: () => ({ data: { items: [{ id: 5, lender: '샘플은행', product_name: '샘플 대출', loan_kind: 'equal_principal_interest', monthly_payment: '90000', monthly_payment_source: 'manual', repayment_method: 'principal_interest' }] }, isLoading: false, error: null }),
  usePatchTossGroupLiquidity: () => ({ isPending: false }),
  usePatchAssetLiquidity: () => ({ mutateAsync: state.patch, isPending: false }),
}))

describe('AssetMetaPage', () => {
  beforeEach(() => { state.tier = null; state.cash = null; state.undecided = false; state.patch.mockReset().mockResolvedValue({}) })

  const open = () => render(<MemoryRouter><AssetMetaPage /></MemoryRouter>)
  const tier = (name: string) => within(screen.getByRole('group', { name: '테스트 통장 쓸 수 있는 때' })).getByRole('button', { name })
  const cash = (name: string) => within(screen.getByRole('group', { name: '테스트 통장 비상금 계산' })).getByRole('button', { name })

  it.each([['cash', '바로'], ['cash_equivalent', '바로'], ['locked', '묶임'], ['unknown', null]])(
    '이전 등급 %s를 표시하고 비상금 계산만 바꾸면 원래 등급을 보존한다', async (stored, expected) => {
      state.tier = stored
      open()
      for (const label of ['바로', '며칠 안', '묶임']) expect(tier(label)).toHaveAttribute('aria-pressed', String(label === expected))
      expect(screen.getByText(new RegExp('1개 자산 · 쓸 수 있는 때 미정 ' + (expected ? 0 : 1) + '개'))).toBeVisible()
      fireEvent.click(cash('빼기'))
      await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { is_cash_equivalent: false } }))
    },
  )

  it('등급이 비어도 자동 판단 근거를 표시하고 쓸 수 있는 때만 바꾸면 비상금 계산은 보내지 않는다', async () => {
    open()
    expect(screen.getByText('2026년 6월 1일')).toBeInTheDocument()
    expect(screen.getByText('1개 자산 · 쓸 수 있는 때 미정 1개 · 비상금 계산 보류 0개')).toBeVisible()
    expect(screen.getByText('✓ 자동 포함 · 자산 종류')).toBeVisible()
    expect(cash('자동')).toHaveAttribute('aria-pressed', 'true')
    expectInfoTooltip(screen.getByRole('button', { name: '자산 설명' }), '근거가 모자라면 계산에서 뺍니다')
    fireEvent.click(tier('바로'))
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { liquidity_tier: 'immediate' } }))
    expect(document.body.textContent).not.toContain('원원')
  })

  it.each([['넣기', true], ['빼기', false]] as const)('명시적 %s 변경만 전송한다', async (label, value) => {
    open()
    fireEvent.click(cash(label))
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { is_cash_equivalent: value } }))
  })

  it('명시적 제외를 자동으로 되돌릴 때만 null을 보낸다', async () => {
    state.cash = false
    open()
    expect(screen.getByText('제외 · 직접 지정')).toBeVisible()
    expect(cash('빼기')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(cash('자동'))
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { is_cash_equivalent: null } }))
  })

  it('이미 정한 값을 다시 누르면 보내지 않고, 지우기는 등급만 비운다', async () => {
    state.tier = 'near_liquid'
    open()
    fireEvent.click(cash('자동'))
    fireEvent.click(tier('며칠 안'))
    expect(state.patch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '테스트 통장 쓸 수 있는 때 지우기' }))
    await waitFor(() => expect(state.patch).toHaveBeenCalledTimes(1))
    expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { liquidity_tier: null } })
  })

  it('판단을 미룬 자산은 맨 위에서 바로 넣거나 뺄 수 있다', async () => {
    state.undecided = true
    open()
    expect(screen.getByText(/비상금 계산에 넣을지 정하지 않았습니다/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '테스트 통장 비상금 계산에 넣기' }))
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith({ id: 1, data: { is_cash_equivalent: true } }))
  })

  it('대출 상환 정보는 보이기만 하고 고치기는 대출 연결로 보낸다', () => {
    open()
    const list = screen.getByRole('list', { name: '대출 상환 정보' })
    expect(list).toHaveTextContent('90,000원')
    expect(within(list).getByRole('link', { name: '샘플 대출 대출 연결에서 고치기' })).toHaveAttribute('href', '/cleanup/loans')
  })
})
