import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Toaster } from '../../ds/toast'
import { getToasts } from '../../ds/toastStore'
import { ClassificationPage } from '../../features/workbench/ClassificationPage'
import { TransactionSheetContext } from '../../features/transactions/transactionSheetContext'
import type { SpendCubeQuery, SpendCubeRow } from '../../types/metrics'
import type { TransactionListParams } from '../../types/transaction'
import { cubeFixture, dataStatusFixture, failed, query } from './metricsFixtures'
import { txFixture } from './workbenchFixtures'

const mocks = vi.hoisted(() => ({
  setDefault: vi.fn(),
  deleteDefault: vi.fn(),
  bulk: vi.fn(),
  openSheet: vi.fn(),
  listApi: vi.fn(),
  writeAccess: vi.fn(),
}))

let cubeRows: Array<Partial<SpendCubeRow> & { amount: number }> = []
let cubeError = false
const cubeCalls: SpendCubeQuery[] = []
const listHookCalls: TransactionListParams[] = []

vi.mock('../../hooks/useMetrics', () => ({
  useDataStatus: () => query(dataStatusFixture()),
  useSpendCube: (params: SpendCubeQuery | null) => {
    if (params) cubeCalls.push(params)
    if (cubeError) return failed('503: down')
    return query(cubeFixture(cubeRows, params?.group_by ?? []))
  },
}))

vi.mock('../../hooks/useNature', () => ({
  useSetCategoryDefault: () => ({ mutateAsync: mocks.setDefault, isPending: false }),
  useDeleteCategoryDefault: () => ({ mutateAsync: mocks.deleteDefault, isPending: false }),
  useBulkSetAdjustability: () => ({ mutateAsync: mocks.bulk, isPending: false }),
}))

vi.mock('../../hooks/useTransactions', () => ({
  useTransactionList: (params: TransactionListParams) => {
    listHookCalls.push(params)
    return query({ total: 3, page: 1, per_page: 50, items: [
      txFixture(41, { merchant: '샘플 카페', effective_category_major: '샘플 식비', effective_category_minor: '카페', amount: -5_000 }),
      txFixture(42, { merchant: '샘플 카페 본점', effective_category_major: '샘플 식비', effective_category_minor: '카페', amount: -6_000 }),
      txFixture(43, { merchant: '샘플 카페', effective_category_major: '샘플 식비', effective_category_minor: '카페', amount: -4_000 }),
    ] })
  },
}))

vi.mock('../../api/transactions', () => ({
  transactionApi: { list: (params: TransactionListParams) => mocks.listApi(params) },
}))

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => mocks.writeAccess() }))

function renderPage(path = '/cleanup/inbox') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <TransactionSheetContext.Provider value={mocks.openSheet}><ClassificationPage /></TransactionSheetContext.Provider>
      <Toaster />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  cubeRows = [
    { effective_category_major: '샘플 생활', effective_category_minor: null, merchant: '샘플 마트', amount: 90_000, transaction_count: 3 },
    { effective_category_major: '샘플 식비', effective_category_minor: '카페', merchant: '샘플 카페', amount: 250_000, transaction_count: 40 },
    { effective_category_major: '샘플 교통', effective_category_minor: null, merchant: '샘플 택시', amount: 120_000, transaction_count: 8 },
    { effective_category_major: '샘플 식비', effective_category_minor: '카페', merchant: '샘플 환불처', amount: -3_000, transaction_count: 1 },
  ]
  cubeError = false
  cubeCalls.length = 0
  listHookCalls.length = 0
  mocks.setDefault.mockReset().mockResolvedValue({ id: 77, category_major: '샘플 식비', category_minor: null, adjustability: 'adjustable', created_at: '', updated_at: '' })
  mocks.deleteDefault.mockReset().mockResolvedValue(undefined)
  mocks.bulk.mockReset().mockImplementation(async ({ transaction_ids }: { transaction_ids: number[] }) => ({ transaction_ids, changed_count: transaction_ids.length }))
  mocks.openSheet.mockClear()
  mocks.writeAccess.mockReset().mockReturnValue(true)
  mocks.listApi.mockReset().mockImplementation(async (params: TransactionListParams) => ({
    total: 3,
    page: params.page,
    per_page: 200,
    items: [
      txFixture(41, { merchant: '샘플 카페', effective_category_major: '샘플 식비', effective_category_minor: '카페' }),
      txFixture(43, { merchant: '샘플 카페', effective_category_major: '샘플 식비', effective_category_minor: '카페' }),
      // 부분 일치 검색에 걸린 다른 거래처·다른 소분류는 고른 묶음이 아니다
      txFixture(44, { merchant: '샘플 카페 본점', effective_category_major: '샘플 식비', effective_category_minor: '카페' }),
      txFixture(45, { merchant: '샘플 카페', effective_category_major: '샘플 식비', effective_category_minor: '디저트' }),
    ],
  }))
  for (const item of getToasts()) item.action = undefined
})

function queueTitles(): string[] {
  const queue = screen.getByRole('list', { name: '분류 큐' })
  return within(queue).getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent ?? '')
}

describe('ClassificationPage — 정리 · 분류 큐', () => {
  it('조정 가능성이 미정인 지출만 묻고, 금액 영향이 큰 묶음부터 보인다', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '지출 분류' })).toBeInTheDocument()
    expect(cubeCalls[cubeCalls.length - 1]).toEqual(expect.objectContaining({
      adjustability: 'undecided',
      group_by: ['effective_category_major', 'effective_category_minor', 'merchant'],
    }))
    // 반복 여부만 빈 거래는 큐의 조건이 아니다 (조정 가능성 미정만)
    expect(JSON.stringify(cubeCalls)).not.toMatch(/recurring/)
    expect(queueTitles()).toEqual(['샘플 카페', '샘플 택시', '샘플 마트', '샘플 환불처'])
    const top = within(screen.getByRole('list', { name: '분류 큐' })).getAllByRole('listitem')[0]
    expect(top).toHaveTextContent('250,000원')
    expect(top).toHaveTextContent('40건')
    expect(screen.queryByText(/반복|매월 반복|승인 대기|신뢰도/)).not.toBeInTheDocument()
  })

  it('한 번의 조작으로 카테고리 전체에 기본값을 주고, 되돌리기를 제공한다', async () => {
    renderPage('/cleanup/inbox?view=category')
    const row = screen.getAllByText('샘플 식비')[0].closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: '카테고리 샘플 식비 기본값을 조정 가능(으)로' }))
    await waitFor(() => expect(mocks.setDefault).toHaveBeenCalledWith({ category_major: '샘플 식비', category_minor: null, adjustability: 'adjustable' }))
    expect(await screen.findByText("'샘플 식비' 카테고리 기본값을 '조정 가능'(으)로 정했습니다")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    await waitFor(() => expect(mocks.deleteDefault).toHaveBeenCalledWith(77))
  })

  it('한 번의 조작으로 같은 거래처(같은 카테고리·소분류)의 미정 거래에만 값을 준다', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '샘플 카페 미정 거래를 보호(으)로' }))
    await waitFor(() => expect(mocks.bulk).toHaveBeenCalledTimes(1))
    expect(mocks.listApi).toHaveBeenCalledWith(expect.objectContaining({ type: '지출', adjustability: 'undecided', category_major: '샘플 식비', category_minor: '카페', merchant: '샘플 카페', page: 1 }))
    expect(mocks.bulk).toHaveBeenCalledWith({ transaction_ids: [41, 43], adjustability: 'protected' })
    expect(await screen.findByText("'샘플 카페' 거래 2건을 '보호'(으)로 정했습니다")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    await waitFor(() => expect(mocks.bulk).toHaveBeenLastCalledWith({ transaction_ids: [41, 43], adjustability: null }))
  })

  it('정기 지급 등록은 고른 묶음의 거래처·카테고리만 채워 등록 화면으로 보낸다 (값은 미리 고르지 않는다)', () => {
    renderPage()
    const row = screen.getByText('샘플 카페').closest('li') as HTMLElement
    const link = within(row).getByRole('link', { name: /정기 지급으로 등록$/ })
    const url = new URL(link.getAttribute('href') ?? '', 'http://x')
    expect(url.pathname).toBe('/cleanup/recurring')
    expect(Object.fromEntries(url.searchParams)).toEqual({ new: '1', category_major: '샘플 식비', category_minor: '카페', merchant: '샘플 카페' })
  })

  it('묶음을 펼치면 정확히 일치한 미정 거래를 보이고 한 건은 통합 편집창을 연다', () => {
    renderPage()
    const row = screen.getByText('샘플 카페').closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: '샘플 카페 거래 보기' }))
    const list = within(row).getByRole('list', { name: '샘플 카페 미정 거래' })
    // 같은 거래처 이름만 (부분 일치 제외)
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(listHookCalls[listHookCalls.length - 1]).toEqual(expect.objectContaining({ adjustability: 'undecided', category_major: '샘플 식비', category_minor: '카페', merchant: '샘플 카페' }))
    const button = within(list).getAllByRole('button', { name: /거래 고치기$/ })[0]
    fireEvent.click(button)
    expect(mocks.openSheet).toHaveBeenCalledWith({ id: 41, trigger: button })
    expect(mocks.bulk).not.toHaveBeenCalled()
  })

  it('선택한 건을 한 번에 저장하고 422 거래별 사유를 표시하며 선택을 유지한다', async () => {
    mocks.bulk.mockRejectedValueOnce(new Error('422: ' + JSON.stringify({
      detail: { code: 'bulk_transaction_edit_rejected', rejections: [
        { transaction_id: 43, reason_code: 'loan_linked', detail: 'A linked loan fixes adjustability to protected.' },
      ] },
    })))
    renderPage()
    const row = screen.getByText('샘플 카페').closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: '샘플 카페 거래 보기' }))
    const boxes = within(row).getAllByRole('checkbox')
    boxes.forEach((box) => fireEvent.click(box))
    fireEvent.click(within(row).getByRole('button', { name: '선택 거래 조정 가능 저장' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent(/아무 거래도 바꾸지 않았습니다.*거래 #43.*대출에 연결/)
    expect(mocks.bulk).toHaveBeenCalledTimes(1)
    expect(mocks.bulk).toHaveBeenCalledWith({ transaction_ids: [41, 43], adjustability: 'adjustable' })
    for (const box of boxes) expect(box).toBeChecked()
  })

  it('200건 넘는 묶음은 나눠 부분 저장하지 않는다', async () => {
    const largeGroup = Array.from({ length: 201 }, (_, index) =>
      txFixture(index + 1000, { merchant: '샘플 카페', effective_category_major: '샘플 식비', effective_category_minor: '카페' }))
    mocks.listApi.mockImplementation(async ({ page = 1 }: TransactionListParams) => ({
      total: largeGroup.length, page, per_page: 200, items: largeGroup.slice((page - 1) * 200, page * 200),
    }))
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '샘플 카페 미정 거래를 보호(으)로' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('한 번에 200건까지만 저장')
    expect(mocks.bulk).not.toHaveBeenCalled()
  })

  it('카테고리별로 묶어 볼 수 있다', () => {
    renderPage('/cleanup/inbox?view=category')
    expect(cubeCalls[cubeCalls.length - 1]).toEqual(expect.objectContaining({ group_by: ['effective_category_major'], adjustability: 'undecided' }))
    expect(screen.queryByRole('link', { name: /정기 지급으로 등록$/ })).not.toBeInTheDocument()
  })

  it('수천 묶음도 한 쪽에 25개씩 나눠 보이고 순서를 지킨다', () => {
    cubeRows = Array.from({ length: 3000 }, (_, index) => ({
      effective_category_major: `샘플 분류 ${index % 30}`,
      effective_category_minor: null,
      merchant: `샘플 거래처 ${index}`,
      amount: (index * 7919) % 100_000 + 1,
      transaction_count: 1,
    }))
    const started = performance.now()
    renderPage()
    const elapsed = performance.now() - started
    const titles = queueTitles()
    expect(titles).toHaveLength(25)
    const amounts = cubeRows.map((row) => row.amount).sort((a, b) => b - a)
    expect(within(screen.getByRole('list', { name: '분류 큐' })).getAllByRole('listitem')[0]).toHaveTextContent(`${amounts[0].toLocaleString('ko-KR')}원`)
    expect(screen.getByText('3,000개')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '다음' }))
    expect(queueTitles()[0]).not.toBe(titles[0])
    expect(elapsed).toBeLessThan(2000)
  })

  it('읽기 전용이면 값을 주는 버튼을 잠근다', () => {
    mocks.writeAccess.mockReturnValue(false)
    renderPage()
    expect(screen.getByRole('button', { name: '샘플 카페 미정 거래를 보호(으)로' })).toBeDisabled()
    const row = screen.getByText('샘플 카페').closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: '샘플 카페 거래 보기' }))
    for (const box of within(row).getAllByRole('checkbox')) expect(box).toBeDisabled()
    expect(within(row).getByRole('button', { name: '선택 거래 보호 저장' })).toBeDisabled()
    fireEvent.click(screen.getByRole('tab', { name: '카테고리별' }))
    for (const button of screen.getAllByRole('button', { name: '카테고리 샘플 식비 기본값을 보호(으)로' })) expect(button).toBeDisabled()
  })

  it('미정 지출이 없으면 빈 상태를, 읽기 실패면 오류를 보인다', () => {
    cubeRows = []
    const view = renderPage()
    expect(screen.getByText('조정 가능성이 미정인 지출이 없습니다.')).toBeInTheDocument()
    view.unmount()
    cubeError = true
    renderPage()
    expect(screen.getByText('데이터베이스 조회가 실패했습니다. 잠시 뒤 다시 시도해 주세요.')).toBeInTheDocument()
  })

  it('달별 미정 금액을 최근 12개월로 물어 막대로 보인다', () => {
    cubeRows = [{ period: '2026-07', amount: 40_000 }]
    renderPage()
    expect(cubeCalls).toContainEqual(expect.objectContaining({ group_by: ['period'], adjustability: 'undecided' }))
    expect(screen.getByRole('img', { name: /달별 미정 금액.*2026년 7월 40,000원/ })).toBeInTheDocument()
  })

  it('예전 대출 후보 탭 주소는 대출 연결 화면으로 보낸다', () => {
    render(
      <MemoryRouter initialEntries={['/cleanup/inbox?tab=loan']}>
        <Routes>
          <Route path="/cleanup/inbox" element={<ClassificationPage />} />
          <Route path="/cleanup/loans" element={<p>대출 연결 화면</p>} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByText('대출 연결 화면')).toBeInTheDocument()
  })
})
