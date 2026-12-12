import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AssetMetaPage } from '../../features/data/AssetMetaPage'
import { assetKeys } from '../../hooks/useAssets'
import type { AssetSnapshotsResponse } from '../../types/asset'
import { selectedInvestments } from './sourcePolicyFixtures'
import type { SelectedInvestments } from '../../types/sourcePolicy'

const state = vi.hoisted(() => ({ write: true, selected: undefined as SelectedInvestments | undefined }))
vi.mock('../../hooks/useSourcePolicy', () => ({ useSelectedInvestments: () => ({ data: state.selected }) }))
vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => state.write }))

function fixture(): AssetSnapshotsResponse {
  const base = { snapshot_date: '2030-01-02', side: 'asset', category: '투자', liquidity_tier: null, is_cash_equivalent: null, cash_equivalent_effective: null, cash_equivalent_basis: 'unknown' as const }
  return {
    items: [],
    asset_items: [
      { ...base, id: 10, product_name: '종목 가', amount: '500' },
      { ...base, id: 20, product_name: '종목 나', amount: '900', liquidity_tier: 'near_liquid', is_cash_equivalent: false, cash_equivalent_effective: false, cash_equivalent_basis: 'manual' },
      { ...base, id: 30, product_name: '다른 자산', amount: '600' },
    ],
    toss_group: { snapshot_date: base.snapshot_date, asset_ids: [10, 20], amount: '1400', revision: 'a'.repeat(64) },
  }
}

async function setup(data = fixture(), status = 200) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => init.method === 'PATCH'
    ? Response.json({ updated_count: 2 }, { status }) : Response.json(data))
  vi.stubGlobal('fetch', fetchMock)
  render(<QueryClientProvider client={client}><MemoryRouter><AssetMetaPage /></MemoryRouter></QueryClientProvider>)
  await screen.findByText('다른 자산')
  return { client, fetchMock }
}

const button = (name: string) => screen.getByRole('button', { name })
const select = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const openPreview = () => fireEvent.click(button('일괄 저장'))
const confirm = () => fireEvent.click(button('변경 적용'))

describe('자산 메타의 토스증권 묶음', () => {
  afterEach(() => { state.write = true; state.selected = undefined; vi.unstubAllGlobals() })

  it('자동 판단이 끝난 등급을 미지정에서 빼고 포함과 제외가 다르면 혼합으로 표시한다', async () => {
    const data = fixture()
    data.asset_items[0] = { ...data.asset_items[0], liquidity_tier: 'immediate', cash_equivalent_effective: true, cash_equivalent_basis: 'liquidity_tier' }
    data.asset_items[1] = { ...data.asset_items[1], is_cash_equivalent: null, cash_equivalent_basis: 'liquidity_tier' }
    await setup(data)
    expect(screen.getByText('유동성 혼합 · 현금성 혼합')).toBeVisible()
    expect(screen.getByText('3개 자산 · 유동성 미지정 1개 · 현금성 판단 보류 1개')).toBeVisible()
    expect(screen.queryByText(/미지정 .*종목/)).toBeNull()
    fireEvent.click(button('종목 펼치기'))
    expect(screen.getByText('현금성 자동 포함 · 유동성 등급')).toBeVisible()
    expect(screen.getByText('현금성 자동 제외 · 유동성 등급')).toBeVisible()
    expect(screen.getByText('현금성 판단 보류 · 근거 부족')).toBeVisible()
  })

  it('현재 토스 평가액만 먼저 보여 주고 뱅샐 원본의 일괄 편집은 별도로 유지한다', async () => {
    state.selected = {
      ...selectedInvestments,
      accounts: [{ ...selectedInvestments.accounts[0], effective_source: 'toss_securities_api',
        conflicts: [], fallback_reason: null, replaced_asset_ids: [10, 20] }],
      items: [{ ...selectedInvestments.items[0], source: 'toss_securities_api' }],
    }
    await setup()
    expect(screen.getByText(/오래된 평가값/)).toBeVisible()
    expect(screen.getByText('2종목 · ₩1,400')).not.toBeVisible()
    fireEvent.click(screen.getByText('현재 보유 1종목 · ₩120,000'))
    expect(screen.getByText('테스트 주식')).toBeVisible()
    expect(screen.getByText('다른 자산')).toBeVisible()
    fireEvent.click(screen.getByText(/토스증권 · 뱅샐 기록 설정/))
    expect(button('일괄 편집')).toBeEnabled()
    expect(screen.getByText('2종목 · ₩1,400')).toBeVisible()
  })

  it('토스 계좌 연결을 확인할 수 없으면 대체 사유와 뱅샐 묶음을 유지한다', async () => {
    state.selected = selectedInvestments
    await setup()
    expect(screen.getByText(/선택한 소스의 정상 수집 결과가 없어/)).toBeVisible()
    expect(screen.getByText('2종목 · ₩1,400')).toBeVisible()
    expect(screen.queryByText(/현재 보유/)).toBeNull()
  })

  it('서버가 지정한 종목만 접어 합계와 혼합 상태를 표시하고 종목별 편집을 유지한다', async () => {
    const { fetchMock } = await setup()
    expect(screen.getByText('2종목 · ₩1,400')).toBeVisible()
    expect(screen.getByText('유동성 혼합 · 현금성 혼합')).toBeVisible()
    expect(screen.getByText('유동성 미지정 1종목')).toBeVisible()
    expect(screen.getByText('3개 자산 · 유동성 미지정 2개 · 현금성 판단 보류 2개')).toBeVisible()
    expect(screen.queryByText('종목 가')).toBeNull()
    fireEvent.click(button('종목 펼치기'))
    select('종목 가 현금성', 'include')
    fireEvent.click(button('종목 접기'))
    expect(button('일괄 편집')).toBeDisabled()
    fireEvent.click(button('종목 펼치기'))
    const field = screen.getByLabelText('종목 가 현금성')
    expect(field).toHaveValue('include')
    fireEvent.click(within(screen.getByRole('group', { name: '종목 가' })).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/assets/snapshots/10/liquidity',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ is_cash_equivalent: true }) })))
  })

  it('확인 전에는 전송하지 않고 변경 대상만 한 번에 저장한 뒤 최신 상태를 불러온다', async () => {
    const { client, fetchMock } = await setup()
    client.setQueryData(['read', 'hygiene-summary'], {})
    select('다른 자산 유동성 등급', 'illiquid')
    fireEvent.click(button('종목 펼치기'))
    fireEvent.click(button('일괄 편집'))
    expect(screen.getByLabelText('종목 나 현금성')).toBeDisabled()
    expect(button('일괄 저장')).toBeDisabled()
    select('토스증권 일괄 유동성 등급', 'immediate')
    select('토스증권 일괄 유동성 등급', 'keep')
    expect(button('일괄 저장')).toBeDisabled()
    select('토스증권 일괄 현금성', 'automatic')
    openPreview()
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('토스증권 2종목 일괄 변경')
    expect(dialog).toHaveTextContent('유동성 등급 · 변경 안 함')
    expect(dialog).toHaveTextContent('현금성 · 자동 추정')
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    openPreview()
    confirm()
    await waitFor(() => expect(button('일괄 편집')).toBeEnabled())
    const calls = fetchMock.mock.calls.filter(([, init]) => init.method === 'PATCH')
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toBe('/api/v1/assets/snapshots/toss-group/liquidity')
    expect(JSON.parse(calls[0][1].body as string)).toEqual({
      snapshot_date: '2030-01-02', asset_ids: [10, 20], revision: 'a'.repeat(64), changes: { is_cash_equivalent: null },
    })
    expect(client.getQueryState(['read', 'hygiene-summary'])?.isInvalidated).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(screen.getByLabelText('다른 자산 유동성 등급')).toHaveValue('illiquid')
  })

  it('조회 중 구성이나 설정이 바뀌면 이전 묶음의 확인창을 폐기한다', async () => {
    const { client, fetchMock } = await setup()
    fireEvent.click(button('종목 펼치기'))
    fireEvent.click(button('일괄 편집'))
    select('토스증권 일괄 현금성', 'include')
    openPreview()
    const fresh = fixture()
    fresh.toss_group!.revision = 'b'.repeat(64)
    act(() => { client.setQueryData(assetKeys.snapshots(), fresh) })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(button('일괄 편집')).toBeEnabled()
    expect(screen.getByLabelText('종목 나 현금성')).toBeEnabled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('충돌이면 이전 편집을 재시도하지 않고 묶음을 다시 조회한다', async () => {
    const { fetchMock } = await setup(fixture(), 409)
    fireEvent.click(button('일괄 편집'))
    select('토스증권 일괄 유동성 등급', 'illiquid')
    openPreview()
    confirm()
    await waitFor(() => expect(button('일괄 편집')).toBeEnabled())
    expect(fetchMock.mock.calls.map(([, init]) => init.method ?? 'GET')).toEqual(['GET', 'PATCH', 'GET'])
    fireEvent.click(button('일괄 편집'))
    expect(button('일괄 저장')).toBeDisabled()
  })

  it('일시 오류는 편집 내용을 보존하고 미지정과 명시적 제외를 구별해 보낸다', async () => {
    const { fetchMock } = await setup(fixture(), 503)
    fireEvent.click(button('일괄 편집'))
    select('토스증권 일괄 유동성 등급', '')
    select('토스증권 일괄 현금성', 'exclude')
    openPreview()
    confirm()
    await waitFor(() => expect(button('일괄 저장')).toBeEnabled())
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string).changes).toEqual({ liquidity_tier: null, is_cash_equivalent: false })
    expect(screen.getByLabelText('토스증권 일괄 유동성 등급')).toHaveValue('')
    expect(screen.getByLabelText('토스증권 일괄 현금성')).toHaveValue('exclude')
  })

  it('읽기 전용이어도 합계와 개별 종목을 확인할 수 있다', async () => {
    state.write = false
    await setup()
    expect(button('일괄 편집')).toBeDisabled()
    fireEvent.click(button('종목 펼치기'))
    expect(screen.getByLabelText('종목 나 현금성')).toBeDisabled()
  })

  it('구성 자산을 전부 찾지 못하면 개별 표시만 한다', async () => {
    const data = fixture()
    data.toss_group!.asset_ids.push(99)
    await setup(data)
    expect(screen.queryByRole('button', { name: '일괄 편집' })).toBeNull()
    expect(screen.getByLabelText('종목 가 현금성')).toBeEnabled()
    expect(screen.getByLabelText('종목 나 현금성')).toBeEnabled()
  })
})
