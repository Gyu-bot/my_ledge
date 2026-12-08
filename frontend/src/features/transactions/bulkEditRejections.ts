export const BULK_TRANSACTION_LIMIT = 200

const REASON_LABELS = new Map([
  ['not_found', '거래를 찾을 수 없음'],
  ['inactive', '삭제·병합·교체로 비활성인 거래'],
  ['not_krw', '원화 거래가 아님'],
  ['wrong_type', '이 작업에 해당하는 거래 유형이 아님'],
  ['loan_linked', '대출에 연결되어 보호로 고정된 거래'],
  ['installment_linked', '할부에 연결되어 보호로 고정된 거래'],
  ['fully_allocated_refund', '환불 전액이 원구매에 배분되어 원구매의 조정 가능성을 따르는 거래'],
])

interface BulkRejection {
  id: number
  message: string
}

// apiFetch exposes the HTTP status and body in Error.message.
export function parseBulkRejections(error: unknown): BulkRejection[] {
  if (!(error instanceof Error) || !error.message.startsWith('422: ')) return []
  try {
    const body: unknown = JSON.parse(error.message.slice(5))
    if (typeof body !== 'object' || body === null || !('detail' in body)) return []
    const { detail } = body
    if (typeof detail !== 'object' || detail === null || !('code' in detail) || detail.code !== 'bulk_transaction_edit_rejected' ||
      !('rejections' in detail) || !Array.isArray(detail.rejections)) return []
    return (detail.rejections as unknown[]).flatMap((entry) => {
      if (typeof entry !== 'object' || entry === null || !('transaction_id' in entry) ||
        typeof entry.transaction_id !== 'number' || !('reason_code' in entry) || typeof entry.reason_code !== 'string') return []
      return [{ id: entry.transaction_id, message: REASON_LABELS.get(entry.reason_code) ?? '이 값을 바꿀 수 없는 거래' }]
    })
  } catch {
    return []
  }
}
