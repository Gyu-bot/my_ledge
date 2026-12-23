import { expectInfoTooltip } from '../expectInfoTooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Toaster } from '../../ds/toast'
import { dismissToast, getToasts } from '../../ds/toastStore'
import { ImportPage } from '../../features/data/ImportPage'
import type { UploadPreviewResponse } from '../../types/upload'

function query<T>(data: T) {
  return { data, isLoading: false, error: null, refetch: vi.fn() }
}

const mocks = vi.hoisted(() => ({
  previewMutateAsync: vi.fn(),
  applyMutateAsync: vi.fn(),
  resetMutateAsync: vi.fn(),
  rollbackMutateAsync: vi.fn(),
  rollbackPoints: vi.fn(),
  logs: vi.fn(),
  writeAccess: vi.fn(),
}))

vi.mock('../../hooks/useUpload', () => ({
  useUploadPreview: () => ({ mutateAsync: mocks.previewMutateAsync, isPending: false }),
  useApplyUploadPreview: () => ({ mutateAsync: mocks.applyMutateAsync, isPending: false }),
  useResetData: () => ({ mutateAsync: mocks.resetMutateAsync, isPending: false }),
  useRollbackPoints: () => query(mocks.rollbackPoints()),
  useRollbackUpload: () => ({ mutateAsync: mocks.rollbackMutateAsync, isPending: false }),
  useUploadLogs: () => query(mocks.logs()),
}))

vi.mock('../../hooks/useMetrics', () => ({
  useReadDataStatus: () => query({ data: { transaction_coverage: { first_transaction_date: '2025-03-12', transaction_as_of: '2026-06-10' } } }),
}))

vi.mock('../../hooks/useWriteAccess', () => ({ useWriteAccess: () => mocks.writeAccess() }))

function renderPage() {
  return render(<MemoryRouter><ImportPage /><Toaster /></MemoryRouter>)
}

function openDanger() {
  fireEvent.click(screen.getByRole('button', { name: '위험한 작업 열기' }))
}

const previewResponse: UploadPreviewResponse = {
  filename: 'finance.xlsx',
  snapshot_date: '2026-06-10',
  summary: {
    parsed_transaction_count: 3,
    safe_change_count: 1,
    review_required_count: 2,
    change_type_counts: {
      new: 1,
      unchanged: 0,
      source_fields_changed: 0,
      time_shifted: 0,
      possible_replacement: 1,
      missing_from_latest_export: 0,
      possible_duplicate: 1,
      ambiguous: 0,
    },
  },
  safe_changes: [
    {
      change_type: 'new',
      review_required: false,
      auto_apply_safe: true,
      reason: '새로운 원천 행입니다.',
      source_row_hash: 'safe-row',
      existing_transaction_id: null,
      candidate_transaction_ids: [],
      existing_source: null,
      incoming_source: {
        date: '2026-06-10',
        time: '09:30',
        type: '지출',
        category_major: '식비',
        category_minor: '카페',
        description: '커피',
        amount: -4800,
        currency: 'KRW',
        payment_method: '카드',
      },
      field_changes: [],
      preserved_user_fields: [],
      preservation_summary: '사용자 편집값 없음',
    },
  ],
  review_required_changes: [
    {
      change_type: 'possible_replacement',
      review_required: true,
      auto_apply_safe: false,
      reason: '기존 거래를 대체할 가능성이 있습니다.',
      source_row_hash: 'replacement-row',
      existing_transaction_id: 77,
      candidate_transaction_ids: [77],
      existing_source: {
        date: '2026-06-09',
        time: '09:20',
        type: '지출',
        category_major: '식비',
        category_minor: '카페',
        description: '커피',
        amount: -4800,
        currency: 'KRW',
        payment_method: '카드',
      },
      incoming_source: {
        date: '2026-06-10',
        time: '09:30',
        type: '지출',
        category_major: '식비',
        category_minor: '카페',
        description: '커피',
        amount: -4800,
        currency: 'KRW',
        payment_method: '카드',
      },
      field_changes: [{ field: 'date', existing_value: '2026-06-09', incoming_value: '2026-06-10' }],
      preserved_user_fields: ['memo'],
      preservation_summary: 'memo 보존',
    },
    {
      change_type: 'possible_duplicate',
      review_required: true,
      auto_apply_safe: false,
      reason: '중복 후보가 여럿입니다.',
      source_row_hash: 'duplicate-row',
      existing_transaction_id: null,
      candidate_transaction_ids: [90, 91],
      existing_source: null,
      incoming_source: {
        date: '2026-06-11',
        time: '11:00',
        type: '지출',
        category_major: '교통',
        category_minor: null,
        description: '택시',
        amount: -12000,
        currency: 'KRW',
        payment_method: '카드',
      },
      field_changes: [],
      preserved_user_fields: [],
      preservation_summary: '수동 확인 필요',
    },
  ],
}

function chooseFileAndDate(container: HTMLElement) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')
  expect(input).not.toBeNull()
  if (!input) return

  fireEvent.change(input, { target: { files: [new File(['xlsx'], 'finance.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })] } })
  fireEvent.change(screen.getByLabelText('스냅샷 날짜 (필수)'), { target: { value: '2026-06-10' } })
}

describe('ImportPage', () => {
  beforeEach(() => {
    for (const item of getToasts()) dismissToast(item.id)
    mocks.previewMutateAsync.mockReset()
    mocks.applyMutateAsync.mockReset()
    mocks.resetMutateAsync.mockReset()
    mocks.rollbackMutateAsync.mockReset().mockResolvedValue({ restored_counts: {} })
    mocks.rollbackPoints.mockReset().mockReturnValue([])
    mocks.logs.mockReset().mockReturnValue({ items: [{ id: 1, uploaded_at: '2026-06-10T09:00:00', filename: 'finance.xlsx', snapshot_date: '2026-06-10', tx_total: 3, tx_new: 1, tx_skipped: 2, status: 'success', error_message: null }] })
    mocks.writeAccess.mockReset().mockReturnValue(true)
    mocks.previewMutateAsync.mockResolvedValue(previewResponse)
    mocks.applyMutateAsync.mockResolvedValue({
      status: 'success',
      upload_id: 12,
      filename: 'finance.xlsx',
      snapshot_date: '2026-06-10',
      summary: {
        parsed_transaction_count: 3,
        selected_change_count: 1,
        applied_change_count: 1,
        change_type_counts: previewResponse.summary.change_type_counts,
      },
      snapshots: {
        asset_snapshots: 2,
        insurance_contracts: 1,
        investments: 3,
        loans: 4,
      },
      applied_changes: [previewResponse.safe_changes[0]],
    })
    mocks.resetMutateAsync.mockResolvedValue({ scope: 'transactions_only', deleted: { transactions: 0, asset_snapshots: 0, investments: 0, loans: 0 }, upload_logs_retained: true })
  })

  it('가져오기 단계, 거래 범위, 가져온 기록을 렌더하고 위험한 작업은 닫힌 채 따로 둔다', () => {
    mocks.rollbackPoints.mockReturnValue([{ upload_id: 1, can_rollback: true, changed_tables: [] }])
    renderPage()
    expect(screen.getByRole('list', { name: '가져오기 단계' })).toBeInTheDocument()
    expect(screen.getByText('파일 고르기').closest('li')).toHaveAttribute('aria-current', 'step')
    expect(screen.getByText(/거래는 2026년 6월 10일까지 있습니다/)).toBeInTheDocument()
    expect(screen.getByText('finance.xlsx')).toBeInTheDocument()
    // 상태는 예외일 때만 붙인다
    expect(screen.queryByText(/반영됨/)).not.toBeInTheDocument()
    // 평소 흐름(업로드·이력)에서는 되돌리기·초기화를 누를 수 없다
    expect(screen.queryByRole('button', { name: '되돌리기' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '초기화 실행' })).not.toBeInTheDocument()
    expect(screen.queryByText('Danger Zone')).not.toBeInTheDocument()
    const danger = screen.getByRole('region', { name: '위험한 작업' })
    const toggle = within(danger).getByRole('button', { name: '위험한 작업 열기' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(within(danger).getByRole('button', { name: '되돌리기' })).toBeInTheDocument()
    expect(within(danger).getByRole('button', { name: '초기화 실행' })).toBeInTheDocument()
    expect(within(danger).getByRole('button', { name: '위험한 작업 닫기' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('가져온 기록에는 되돌리기 버튼이 없다 (위험한 작업 칸에만 있다)', () => {
    mocks.rollbackPoints.mockReturnValue([{ upload_id: 1, can_rollback: true, changed_tables: [] }])
    renderPage()
    const list = screen.getByRole('list', { name: '가져온 기록' })
    expect(within(list).queryByRole('button')).not.toBeInTheDocument()
  })

  it('파일과 기준일로 미리보기를 만든 뒤 기본 선택된 안전 변경을 적용한다', async () => {
    const { container } = renderPage()
    chooseFileAndDate(container)

    fireEvent.click(screen.getByRole('button', { name: '바뀌는 내용 보기' }))

    expect(await screen.findByRole('heading', { name: '바뀌는 내용' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '바로 넣어도 되는 변경' })).toBeInTheDocument()
    const review = screen.getByRole('region', { name: '보고 정할 변경' })
    expect(within(review).getByRole('checkbox', { name: /바꿔 넣기/ })).not.toBeChecked()
    expect(within(review).getByText('직접 고친 값은 그대로 둠: 메모')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '고른 1건 반영' }))

    await waitFor(() => {
      expect(mocks.applyMutateAsync).toHaveBeenCalledWith({
        file: expect.objectContaining({ name: 'finance.xlsx' }),
        snapshotDate: '2026-06-10',
        selections: [{ change_type: 'new', source_row_hash: 'safe-row', existing_transaction_id: null }],
      })
    })
    expect(
      await screen.findByText('장부에 적은 변경 1건, 스냅샷 자산 2건, 보험 1건, 투자 3건, 대출 4건'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '지출 분류하기' })).toHaveAttribute('href', '/cleanup/inbox')
  })

  it('뱅샐 기간 파일명은 끝 날짜를 스냅샷 기준일로 자동 입력한다', async () => {
    const { container } = renderPage()
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    if (!input) throw new Error('file input missing')

    fireEvent.change(input, { target: { files: [new File(['xlsx'], '강민규님_2025-10-17~2026-10-17.xlsx')] } })
    expect(screen.getByLabelText('스냅샷 날짜 (필수)')).toHaveValue('2026-10-17')
    expectInfoTooltip(screen.getByRole('button', { name: '스냅샷 날짜 설명' }), '파일 이름의 마지막 날짜를 넣었습니다')

    fireEvent.click(screen.getByRole('button', { name: '바뀌는 내용 보기' }))
    await waitFor(() => {
      expect(mocks.previewMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ snapshotDate: '2026-10-17' }))
    })

    // 미리보기에서 취소하면 같은 파일로 날짜 단계에 돌아온다
    fireEvent.click(await screen.findByRole('button', { name: '취소' }))
    fireEvent.change(screen.getByLabelText('스냅샷 날짜 (필수)'), { target: { value: '2026-10-16' } })
    fireEvent.click(screen.getByRole('button', { name: '스냅샷 날짜 설명' }))
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('파일 이름')
  })

  it('중복 후보와 모호한 항목은 수동 확인 상태로 잠근다', async () => {
    const { container } = renderPage()
    chooseFileAndDate(container)

    fireEvent.click(screen.getByRole('button', { name: '바뀌는 내용 보기' }))

    const duplicate = await screen.findByRole('checkbox', { name: /중복 의심/ })
    expect(duplicate).toBeDisabled()
    expect(duplicate).not.toBeChecked()
    expect(screen.getByText('같은 거래가 여럿이라 여기서 넣을 수 없습니다.')).toBeInTheDocument()
  })

  it('되돌린 업로드의 상태를 표시한다', () => {
    mocks.logs.mockReturnValue({ items: [{ id: 1, uploaded_at: '2026-06-10T09:00:00', status: 'rolled_back' }] })
    renderPage()
    expect(screen.getByText('되돌림')).toBeInTheDocument()
  })

  it('되돌릴 지점이 없으면 버튼 대신 안내를 보이고, 쓰기 권한이 없으면 잠근다', () => {
    mocks.rollbackPoints.mockReturnValue([{ upload_id: 2, can_rollback: false, changed_tables: [] }])
    const { rerender } = renderPage()
    openDanger()
    expect(screen.queryByRole('button', { name: '되돌리기' })).not.toBeInTheDocument()
    expect(screen.getByText('지금 되돌릴 수 있는 가져오기가 없습니다.')).toBeInTheDocument()
    mocks.rollbackPoints.mockReturnValue([{ upload_id: 1, can_rollback: true, changed_tables: [] }])
    mocks.writeAccess.mockReturnValue(false)
    rerender(<MemoryRouter><ImportPage /><Toaster /></MemoryRouter>)
    expect(screen.getByRole('button', { name: '되돌리기' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '초기화 실행' })).toBeDisabled()
  })

  it('이후 변경이 없으면 한 번 확인하고 accept_changes false를 보낸다', async () => {
    mocks.rollbackPoints.mockReturnValue([{ upload_id: 1, can_rollback: true, changed_tables: [] }])
    renderPage()
    openDanger()
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    const dialog = screen.getByRole('alertdialog', { name: '가져오기 되돌리기' })
    expect(within(dialog).getByText(/이 파일을 반영하기 직전으로 장부를 되돌립니다/)).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText(/그대로 적어 주세요/), { target: { value: '가져오기 되돌리기' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '되돌리기 실행' }))
    await waitFor(() => expect(mocks.rollbackMutateAsync).toHaveBeenCalledWith({ uploadId: 1, acceptChanges: false }))
  })

  it('이후 변경이 있으면 별도 경고를 확인해야 accept_changes true를 보낸다', async () => {
    mocks.rollbackPoints.mockReturnValue([{ upload_id: 1, can_rollback: true, changed_tables: ['transactions', 'loans'] }])
    renderPage()
    openDanger()
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    const first = screen.getByRole('alertdialog', { name: '가져오기 되돌리기' })
    fireEvent.change(within(first).getByLabelText(/그대로 적어 주세요/), { target: { value: '가져오기 되돌리기' } })
    fireEvent.click(within(first).getByRole('button', { name: '다음' }))
    expect(mocks.rollbackMutateAsync).not.toHaveBeenCalled()
    const second = screen.getByRole('alertdialog', { name: '이후 변경도 되돌리기' })
    expect(within(second).getByText('반영한 뒤에 바뀐 내용(거래, 대출)도 함께 사라집니다')).toBeInTheDocument()
    expect(within(second).getByRole('button', { name: '되돌리기 실행' })).toBeDisabled()
    fireEvent.change(within(second).getByLabelText(/그대로 적어 주세요/), { target: { value: '이후 변경도 되돌리기' } })
    fireEvent.click(within(second).getByRole('button', { name: '되돌리기 실행' }))
    await waitFor(() => expect(mocks.rollbackMutateAsync).toHaveBeenCalledWith({ uploadId: 1, acceptChanges: true }))
  })

  it('초기화 실행 시 확인 문구 다이얼로그가 열린다 (스냅샷 포함 안내)', async () => {
    renderPage()
    openDanger()
    fireEvent.click(screen.getByText('거래 + 스냅샷 초기화').closest('button')!)
    fireEvent.click(screen.getByRole('button', { name: '초기화 실행' }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/자산·보험·투자·대출 스냅샷을 모두 지웁니다/)).toBeInTheDocument()
    expect(within(dialog).getByText(/자산 수집 기록, 계좌 연결, 투자 자료 설정도 함께 지웁니다/)).toBeInTheDocument()
    // 확인 문구를 입력하기 전에는 실행되지 않는다
    expect(within(dialog).getByRole('button', { name: '초기화 실행' })).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/그대로 적어 주세요/), { target: { value: '거래 + 스냅샷 초기화' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '초기화 실행' }))
    await waitFor(() => expect(mocks.resetMutateAsync).toHaveBeenCalledWith('transactions_and_snapshots'))
  })
})
