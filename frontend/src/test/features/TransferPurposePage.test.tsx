import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { TransferPurposePage } from '../../features/workbench/TransferPurposePage'
import type { TransferPurposeListResponse } from '../../types/metrics'
import type { TransferPurposeRule } from '../../types/nature'
import { transferItem, transferListFixture, transferRule } from './netWorthFixtures'

// 합성 자료만 사용한다 (공개 저장소).

const state = vi.hoisted(() => ({
  list: null as unknown,
  listError: null as Error | null,
  listParams: [] as unknown[],
  rules: [] as unknown[],
  write: true,
  setPurpose: vi.fn(),
  bulk: vi.fn(),
  createRule: vi.fn(),
  updateRule: vi.fn(),
  deleteRule: vi.fn(),
}))

function query<T>(data: T) {
  return { data, isLoading: false, error: null, refetch: vi.fn() }
}

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => state.write }))

vi.mock('../../hooks/useMetrics', () => ({
  useDataStatus: () => query({ in_progress_period: '2026-07', as_of: { last_closed_period: '2026-06' } }),
  useTransferPurposeList: (params: unknown) => {
    state.listParams.push(params)
    if (state.listError) return { data: undefined, isLoading: false, error: state.listError, refetch: vi.fn() }
    return query(state.list as TransferPurposeListResponse)
  },
}))

vi.mock('../../hooks/useNature', () => ({
  useBulkSetTransferPurpose: () => ({ mutateAsync: state.bulk, isPending: false }),
  useSetTransferPurpose: () => ({ mutateAsync: state.setPurpose, isPending: false }),
  useTransferPurposeRules: () => query({ items: state.rules as TransferPurposeRule[] }),
  useCreateTransferPurposeRule: () => ({ mutateAsync: state.createRule, isPending: false }),
  useUpdateTransferPurposeRule: () => ({ mutateAsync: state.updateRule, isPending: false }),
  useDeleteTransferPurposeRule: () => ({ mutateAsync: state.deleteRule, isPending: false }),
}))

vi.mock('../../hooks/useTransactions', () => ({
  useTransactionFilterOptions: () =>
    query({ category_options: ['이체', '저축'], category_minor_options_by_major: { 이체: ['내계좌이체'], 저축: [] } }),
}))

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}{location.search}</div>
}

function renderPage(path = '/cleanup/transfers') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/cleanup/transfers" element={<><TransferPurposePage /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>,
  )
}

function rows() {
  return within(screen.getByRole('list', { name: '이체 목록' })).getAllByRole('listitem')
}

/** 목록 조회의 마지막 조건. 그래프는 늘 최근 12개월을 따로 읽는다. */
function lastListParams() {
  return state.listParams.filter((params) => (params as { start_date?: string }).start_date !== '2025-08-01').slice(-1)[0]
}

function purposeOf(name: string) {
  return within(screen.getByRole('group', { name: `${name} 이체의 목적` }))
}

function openNewRule() {
  fireEvent.click(screen.getByRole('button', { name: '새 규칙' }))
  return screen.getByRole('button', { name: '규칙 만들기' }).closest('form') as HTMLElement
}

describe('TransferPurposePage (정리 · 이체 목적)', () => {
  beforeEach(() => {
    state.list = transferListFixture([
      transferItem({ transaction_id: 1, merchant: '가상증권', amount: -1_000_000 }),
      transferItem({ transaction_id: 2, merchant: '가상저축은행', amount: -800_000, purpose: 'savings', purpose_source: 'rule_merchant', rule_id: 7, rule_purpose: 'savings' }),
      transferItem({ transaction_id: 3, merchant: '가상증권', amount: 500_000, date: '2026-06-20', purpose: 'investment', purpose_source: 'transaction', transaction_purpose: 'investment' }),
      transferItem({ transaction_id: 4, merchant: '내 다른 통장', amount: -300_000, effective_category_minor: '내계좌이체' }),
    ])
    state.listError = null
    state.listParams = []
    state.rules = [transferRule()]
    state.write = true
    state.setPurpose.mockReset().mockResolvedValue({})
    state.bulk.mockReset().mockImplementation(async ({ transaction_ids }: { transaction_ids: number[] }) => ({ transaction_ids, changed_count: transaction_ids.length }))
    state.createRule.mockReset().mockResolvedValue({})
    state.updateRule.mockReset().mockResolvedValue({})
    state.deleteRule.mockReset().mockResolvedValue(undefined)
  })

  it('목적 미정이 먼저, 그 안에서는 응답 순서(금액 큰 순)로, 지금 목적과 그 출처와 함께 보인다', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '이체 목적' })).toBeInTheDocument()
    const items = rows()
    expect(items.map((item) => within(item).getByRole('heading').textContent)).toEqual(['가상증권', '내 다른 통장', '가상저축은행', '가상증권'])
    // 정하지 않은 줄은 아무 목적도 눌려 있지 않다.
    expect(within(items[0]).queryByRole('button', { pressed: true })).not.toBeInTheDocument()
    expect(within(items[2]).getByRole('button', { pressed: true })).toHaveTextContent('저축')
    expect(items[2]).toHaveTextContent('거래처 규칙')
    expect(within(items[3]).getByRole('button', { name: /이체에서 정한 값 지우기/ })).toBeInTheDocument()
    expect(screen.getByText('목적 미정 1,300,000원')).toBeInTheDocument()
  })

  it('최근 12개월에 보낸 이체를 목적별로 나누고, 받은 이체는 세지 않는다', () => {
    renderPage()
    expect(state.listParams).toContainEqual({ start_date: '2025-08-01', end_date: '2026-07-31', purpose: undefined, limit: 2000 })
    fireEvent.click(screen.getByText(/^달별 보낸 이체/, { selector: 'summary' }))
    const june = within(screen.getByRole('row', { name: /2026년 6월/ })).getAllByRole('cell').map((cell) => cell.textContent)
    expect(june).toEqual(['2026년 6월', '0원', '800,000원', '0원', '0원', '0원', '1,300,000원', '2,100,000원'])
  })

  it('정하지 않은 이체는 아무것도 눌려 있지 않고, 정해진 목적만 눌려 보인다', () => {
    renderPage()
    for (const button of purposeOf('가상증권 2026-06-05').getAllByRole('button')) expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(purposeOf('가상저축은행 2026-06-05').getByRole('button', { name: '저축' })).toHaveAttribute('aria-pressed', 'true')
    expect(purposeOf('가상증권 2026-06-20').getByRole('button', { name: '투자' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('한 이체의 목적을 정하고, 거래에서 정한 값을 지운다', async () => {
    renderPage()
    fireEvent.click(purposeOf('가상증권 2026-06-05').getByRole('button', { name: '투자' }))
    await waitFor(() => expect(state.setPurpose).toHaveBeenCalledWith({ id: 1, value: 'investment' }))
    fireEvent.click(screen.getByRole('button', { name: '가상증권 2026-06-20 이체에서 정한 값 지우기' }))
    await waitFor(() => expect(state.setPurpose).toHaveBeenCalledWith({ id: 3, value: null }))
  })

  it('카드결제대금을 목적으로 정할 수 있다', async () => {
    renderPage()
    fireEvent.click(purposeOf('가상증권 2026-06-05').getByRole('button', { name: '카드결제대금' }))
    await waitFor(() => expect(state.setPurpose).toHaveBeenCalledWith({ id: 1, value: 'card_payment' }))
  })

  it('대출 원금 상환을 목적으로 정할 수 있고, 약정 지급과 다르다는 설명이 붙는다', async () => {
    renderPage()
    const button = purposeOf('가상증권 2026-06-05').getByRole('button', { name: '대출 원금 상환' })
    expect(button).toHaveAttribute('title', expect.stringContaining('정해진 원리금과 이자는 약정 지급'))
    fireEvent.click(button)
    await waitFor(() => expect(state.setPurpose).toHaveBeenCalledWith({ id: 1, value: 'loan_principal' }))
  })

  it('선택 이체를 단일 요청으로 저장하고 422 때 거래별 이유를 보여 준다', async () => {
    state.list = transferListFixture([
      transferItem({ transaction_id: 1, merchant: '가상증권' }),
      transferItem({ transaction_id: 2, merchant: '가상저축은행', currency: 'USD' }),
    ])
    state.bulk.mockRejectedValueOnce(new Error('422: ' + JSON.stringify({
      detail: { code: 'bulk_transaction_edit_rejected', rejections: [
        { transaction_id: 2, reason_code: 'not_krw', detail: 'Only KRW transactions can be edited.' },
      ] },
    })))
    renderPage('/cleanup/transfers?undecided=1')
    expect(lastListParams()).toMatchObject({ purpose: 'undecided' })
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '골라서 정하기' }))
    const items = rows()
    const boxes = items.slice(0, 2).map((item) => within(item).getByRole('checkbox'))
    boxes.forEach((box) => fireEvent.click(box))
    const select = screen.getByLabelText('선택 거래 이체 목적')
    fireEvent.change(select, { target: { value: 'investment' } })
    fireEvent.click(screen.getByRole('button', { name: '이체 목적 일괄 저장' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/아무 거래도 바꾸지 않았습니다.*거래 #2.*원화 거래가 아님/)
    expect(state.bulk).toHaveBeenCalledTimes(1)
    expect(state.bulk).toHaveBeenCalledWith({ transaction_ids: [1, 2], purpose: 'investment' })
    for (const box of boxes) expect(box).toBeChecked()
    expect(state.setPurpose).not.toHaveBeenCalled()
    fireEvent.change(select, { target: { value: 'clear' } })
    fireEvent.click(screen.getByRole('button', { name: '이체 목적 일괄 저장' }))
    await waitFor(() => expect(state.bulk).toHaveBeenLastCalledWith({ transaction_ids: [1, 2], purpose: null }))
    await waitFor(() => expect(boxes[0]).not.toBeChecked())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('필터: 목적 미정만, 기간 — 주소에 남고 조회 조건이 된다', () => {
    renderPage()
    expect(lastListParams()).toEqual({ start_date: undefined, end_date: undefined, purpose: undefined, limit: 2000 })
    fireEvent.click(screen.getByRole('button', { name: '목적 미정만 보기' }))
    expect(lastListParams()).toEqual(expect.objectContaining({ purpose: 'undecided' }))
    fireEvent.change(screen.getByLabelText('기간 시작일'), { target: { value: '2026-06-01' } })
    expect(lastListParams()).toEqual(expect.objectContaining({ start_date: '2026-06-01', purpose: 'undecided' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/cleanup/transfers?undecided=1&start=2026-06-01')
    fireEvent.click(screen.getByRole('button', { name: '기간 지우기' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/cleanup/transfers?undecided=1')
  })

  it('재무상태 대조에서 오면 구간을 기간으로 받고, 그 구간으로 돌아가는 링크를 둔다', () => {
    renderPage('/cleanup/transfers?start=2026-06-01&end=2026-06-30&undecided=1&from=2026-05-31~2026-06-30')
    expect(lastListParams()).toEqual({ start_date: '2026-06-01', end_date: '2026-06-30', purpose: 'undecided', limit: 2000 })
    expect(screen.getByRole('link', { name: /2026-05-31 → 2026-06-30 대조로 돌아가기/ })).toHaveAttribute('href', '/net-worth?start=2026-05-31&end=2026-06-30')
    expect(screen.getByLabelText('기간 시작일')).toHaveValue('2026-06-01')
    expect(screen.getByLabelText('기간 끝 날')).toHaveValue('2026-06-30')
  })

  it('사람이 고른 목적을 같은 거래처 이체 모두에 규칙으로 (확인 뒤 한 번에)', async () => {
    renderPage()
    expect(within(rows()[0]).queryByRole('button', { name: /규칙으로/ })).not.toBeInTheDocument() // 고르지 않은 거래에는 없다
    fireEvent.click(within(rows()[3]).getByRole('button', { name: '같은 거래처 2건에 규칙으로' }))
    const confirm = screen.getByRole('group', { name: '같은 거래처 규칙 확인' })
    expect(within(confirm).getByText(/거래처 '가상증권'의 이체를 '투자'\(으\)로 정하는 규칙을 만듭니다/)).toBeInTheDocument()
    expect(within(confirm).getByText(/이체 2건 중 1건의 목적이 이 규칙을 따릅니다/)).toBeInTheDocument()
    expect(state.createRule).not.toHaveBeenCalled()
    fireEvent.click(within(confirm).getByRole('button', { name: '규칙 만들기' }))
    await waitFor(() => expect(state.createRule).toHaveBeenCalledWith({ match_scope: 'merchant', merchant: '가상증권', direction: 'any', purpose: 'investment' }))
  })

  it('대출 원금 상환 규칙은 고른 이체와 같은 방향으로 시작하고, 모두로 넓히면 다시 빌린 이체를 알린다', async () => {
    state.list = transferListFixture([
      transferItem({ transaction_id: 1, merchant: '가상통장', amount: -100_000, purpose: 'loan_principal', purpose_source: 'transaction', transaction_purpose: 'loan_principal' }),
      transferItem({ transaction_id: 2, merchant: '가상통장', amount: 200_000 }),
    ])
    renderPage()
    const form = openNewRule()
    expect(form).not.toHaveTextContent('다시 빌린 이체')
    fireEvent.change(within(form).getByLabelText('목적'), { target: { value: 'loan_principal' } })
    expect(form).toHaveTextContent('다시 빌린 이체')
    fireEvent.change(within(form).getByLabelText('방향'), { target: { value: 'sent' } })
    expect(form).not.toHaveTextContent('다시 빌린 이체')
    fireEvent.click(screen.getByRole('button', { name: '같은 거래처 2건에 규칙으로' }))
    const confirm = screen.getByRole('group', { name: '같은 거래처 규칙 확인' })
    expect(within(confirm).getByLabelText('방향')).toHaveValue('sent')
    expect(confirm).toHaveTextContent(/거래처 '가상통장'의 보낸 이체를 '대출 원금 상환'\(으\)로 정하는 규칙/)
    expect(confirm).toHaveTextContent(/보낸 이체 1건 중 바뀌는 이체는 없습니다/)
    expect(confirm).not.toHaveTextContent('다시 빌린 이체')
    fireEvent.change(within(confirm).getByLabelText('방향'), { target: { value: 'any' } })
    expect(confirm).toHaveTextContent(/이체 2건 중 1건의 목적이 이 규칙을 따릅니다/)
    expect(confirm).toHaveTextContent(/다시 빌린 이체도 섞이는 곳이라면.*보낸 이체 1건, 받은 이체 1건/)
    fireEvent.change(within(confirm).getByLabelText('방향'), { target: { value: 'sent' } })
    fireEvent.click(within(confirm).getByRole('button', { name: '규칙 만들기' }))
    await waitFor(() => expect(state.createRule).toHaveBeenCalledWith({ match_scope: 'merchant', merchant: '가상통장', direction: 'sent', purpose: 'loan_principal' }))
  })

  it('방향이 다른 규칙은 따로 다룬다: 있는 방향은 바꾸고, 없는 방향은 새로 만들며, 한 방향 규칙이 먼저다', async () => {
    state.list = transferListFixture([
      transferItem({ transaction_id: 1, merchant: '가상통장', amount: -100_000, purpose: 'internal_move', purpose_source: 'transaction', transaction_purpose: 'internal_move' }),
      transferItem({ transaction_id: 2, merchant: '가상통장', amount: -50_000, purpose: 'loan_principal', purpose_source: 'rule_merchant', rule_id: 8 }),
      transferItem({ transaction_id: 3, merchant: '가상통장', amount: 200_000 }),
    ])
    state.rules = [transferRule({ id: 8, merchant: '가상통장', direction: 'sent', purpose: 'loan_principal' })]
    renderPage()
    expect(within(screen.getByRole('list', { name: '이체 목적 규칙 목록' })).getByRole('heading')).toHaveTextContent("거래처 '가상통장' · 보낸 이체만")
    fireEvent.click(screen.getByRole('button', { name: '같은 거래처 3건에 규칙으로' }))
    const confirm = screen.getByRole('group', { name: '같은 거래처 규칙 확인' })
    expect(within(confirm).getByLabelText('방향')).toHaveValue('any')
    expect(confirm).toHaveTextContent(/이체 3건 중 1건의 목적이 이 규칙을 따릅니다/)
    expect(confirm).toHaveTextContent(/1건은 한 방향에만 거는 규칙이 먼저 적용됩니다/)
    expect(within(confirm).getByRole('button', { name: '규칙 만들기' })).toBeInTheDocument()
    fireEvent.change(within(confirm).getByLabelText('방향'), { target: { value: 'sent' } })
    expect(confirm).toHaveTextContent(/보낸 이체에는 이미 '대출 원금 상환' 규칙이 있습니다/)
    fireEvent.click(within(confirm).getByRole('button', { name: '규칙 바꾸기' }))
    await waitFor(() => expect(state.updateRule).toHaveBeenCalledWith({ id: 8, data: { purpose: 'internal_move' } }))
    expect(state.createRule).not.toHaveBeenCalled()
  })

  it('같은 거래처 규칙이 이미 있으면 그 규칙을 바꾼다', async () => {
    state.list = transferListFixture([
      transferItem({ transaction_id: 9, merchant: '가상저축은행', purpose: 'internal_move', purpose_source: 'transaction', transaction_purpose: 'internal_move' }),
    ])
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '같은 거래처 1건에 규칙으로' }))
    expect(screen.getByText(/이미 '저축' 규칙이 있습니다/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '규칙 바꾸기' }))
    await waitFor(() => expect(state.updateRule).toHaveBeenCalledWith({ id: 7, data: { purpose: 'internal_move' } }))
  })

  it('규칙 만들기: 목적을 고르기 전에는 만들 수 없다', async () => {
    renderPage()
    const card = openNewRule()
    const submit = within(card).getByRole('button', { name: '규칙 만들기' })
    fireEvent.change(within(card).getByLabelText('거래처 이름'), { target: { value: '가상증권' } })
    expect(submit).toBeDisabled()
    fireEvent.change(within(card).getByLabelText('목적'), { target: { value: 'investment' } })
    fireEvent.click(submit)
    await waitFor(() => expect(state.createRule).toHaveBeenCalledWith({ match_scope: 'merchant', merchant: '가상증권', direction: 'any', purpose: 'investment', label: null }))
  })

  it('카테고리 규칙: 대분류와 (선택) 소분류', async () => {
    renderPage()
    const card = openNewRule()
    fireEvent.change(within(card).getByLabelText('범위'), { target: { value: 'category' } })
    fireEvent.change(within(card).getByLabelText('대분류'), { target: { value: '이체' } })
    fireEvent.change(within(card).getByLabelText('소분류'), { target: { value: '내계좌이체' } })
    fireEvent.change(within(card).getByLabelText('목적'), { target: { value: 'internal_move' } })
    fireEvent.click(within(card).getByRole('button', { name: '규칙 만들기' }))
    await waitFor(() => expect(state.createRule).toHaveBeenCalledWith({ match_scope: 'category', category_major: '이체', category_minor: '내계좌이체', direction: 'any', purpose: 'internal_move', label: null }))
  })

  it('규칙 고치기', async () => {
    renderPage()
    const list = screen.getByRole('list', { name: '이체 목적 규칙 목록' })
    expect(within(list).getByText(/이체 3건에 적용됨/)).toBeInTheDocument()
    fireEvent.click(within(list).getByRole('button', { name: /규칙 고치기/ }))
    fireEvent.change(within(list).getByLabelText('목적'), { target: { value: 'investment' } })
    fireEvent.click(within(list).getByRole('button', { name: '고친 내용 저장' }))
    await waitFor(() => expect(state.updateRule).toHaveBeenCalledWith({ id: 7, data: { match_scope: 'merchant', merchant: '가상저축은행', direction: 'any', purpose: 'investment', label: null } }))
  })

  it('규칙 지우기는 확인 문구를 입력해야 실행된다', async () => {
    renderPage()
    const list = screen.getByRole('list', { name: '이체 목적 규칙 목록' })
    fireEvent.click(within(list).getByRole('button', { name: /규칙 고치기/ }))
    fireEvent.click(within(list).getByRole('button', { name: '규칙 지우기' }))
    const dialog = screen.getByRole('alertdialog', { name: '이체 목적 규칙 지우기' })
    expect(within(dialog).getByText(/이체 3건은 다른 규칙이 없으면 다시 '목적 미정'이 됩니다/)).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: '지우기' })
    expect(confirm).toBeDisabled()
    expect(state.deleteRule).not.toHaveBeenCalled()
    fireEvent.change(within(dialog).getByLabelText(/그대로 적어 주세요/), { target: { value: '지우기' } })
    fireEvent.click(confirm)
    await waitFor(() => expect(state.deleteRule).toHaveBeenCalledWith(7))
  })

  it('이체가 없으면 빈 상태, 조회 실패는 오류 상태', () => {
    state.list = transferListFixture([])
    const { unmount } = renderPage('/cleanup/transfers?undecided=1')
    expect(screen.getByText('이 기간에 목적이 정해지지 않은 이체가 없습니다.')).toBeInTheDocument()
    unmount()
    state.listError = new Error('401: no key')
    renderPage()
    expect(screen.getAllByText('API 키가 없거나 맞지 않아 자료를 읽지 못했습니다.').length).toBeGreaterThan(0)
  })

  it('규칙이 없으면 빈 상태', () => {
    state.rules = []
    renderPage()
    expect(screen.getByText('아직 만든 규칙이 없습니다.')).toBeInTheDocument()
  })

  it('쓰기 권한이 없으면 읽기 전용으로 보인다', () => {
    state.write = false
    renderPage()
    expect(screen.getByText(/API 키가 없어 목적과 규칙을 바꿀 수 없습니다/)).toBeInTheDocument()
    for (const button of purposeOf('가상증권 2026-06-05').getAllByRole('button')) expect(button).toBeDisabled()
    for (const name of ['골라서 정하기', '새 규칙', /규칙 고치기/]) expect(screen.getByRole('button', { name })).toBeDisabled()
  })
})
