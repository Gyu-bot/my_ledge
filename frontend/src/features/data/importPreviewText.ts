import type { BadgeVariant } from '../../ds/Badge'
import { EM_DASH, formatSignedWon } from '../../ds/format'
import type { UploadPreviewChange, UploadPreviewChangeCounts, UploadPreviewChangeType, UploadPreviewFieldDelta, UploadPreviewFieldValue } from '../../types/upload'

export const CHANGE_TEXT: Record<UploadPreviewChangeType, { label: string; variant: BadgeVariant; detail: string }> = {
  new: { label: '새 거래', variant: 'neutral', detail: '' },
  unchanged: { label: '그대로', variant: 'neutral', detail: '이미 있는 거래와 같음' },
  source_fields_changed: { label: '바뀜', variant: 'neutral', detail: '' },
  time_shifted: { label: '시각 바뀜', variant: 'neutral', detail: '' },
  possible_replacement: { label: '바꿔 넣기', variant: 'warn', detail: '고르면 기존 거래 대신 새 거래를 쓰고, 직접 고친 값과 연결은 옮깁니다.' },
  missing_from_latest_export: { label: '! 사라짐', variant: 'warn', detail: '새 파일에 없음. 지우지 않고 표시만 남깁니다.' },
  possible_duplicate: { label: '! 중복 의심', variant: 'warn', detail: '같은 거래가 여럿이라 여기서 넣을 수 없습니다.' },
  ambiguous: { label: '! 짝이 여럿', variant: 'warn', detail: '짝이 될 거래가 여럿이라 여기서 넣을 수 없습니다.' },
}

const FIELD_NAMES: Record<string, string> = {
  date: '날짜', time: '시각', type: '종류', type_user: '직접 고친 유형', category_major: '대분류', category_minor: '소분류', description: '내용',
  amount: '금액', currency: '통화', payment_method: '결제수단', memo: '메모', merchant: '거래처 이름',
  category_major_user: '직접 고친 대분류', category_minor_user: '직접 고친 소분류',
}
export const fieldName = (field: string) => FIELD_NAMES[field] ?? '그 밖의 값'

function fieldValue(field: string, value: UploadPreviewFieldValue): string {
  if (value === null || value === '') return EM_DASH
  if (field === 'amount' && typeof value === 'number') return formatSignedWon(value)
  if (field === 'time' && typeof value === 'string') return value.slice(0, 5)
  return typeof value === 'number' ? value.toLocaleString('ko-KR') : value
}

export function fieldChangeText(change: UploadPreviewFieldDelta): string {
  return `${fieldName(change.field)} ${fieldValue(change.field, change.existing_value)} → ${fieldValue(change.field, change.incoming_value)}`
}

export function keptFieldsText(change: UploadPreviewChange): string | null {
  return change.preserved_user_fields.length ? `직접 고친 값은 그대로 둠: ${change.preserved_user_fields.map(fieldName).join(', ')}` : null
}

export interface PreviewCounts { added: number; same: number; changed: number; missing: number; manual: number }

export function previewCounts(counts: UploadPreviewChangeCounts): PreviewCounts {
  return {
    added: counts.new,
    same: counts.unchanged,
    changed: counts.source_fields_changed + counts.time_shifted + counts.possible_replacement,
    missing: counts.missing_from_latest_export,
    manual: counts.possible_duplicate + counts.ambiguous,
  }
}
