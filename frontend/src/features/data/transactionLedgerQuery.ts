import type { TransactionListParams } from '../../types/transaction'
import { FLOW_ROW_LABELS } from '../analysis/flowMeasures'
import { ADJUSTABILITY_SOURCE_TEXT, ADJUSTABILITY_TEXT, COMMITMENT_KIND_TEXT } from '../classification/labels'

export const LEDGER_PAGE_SIZE = 40
export const LEDGER_SORTS = {
  date_desc: '최근순',
  date_asc: '오래된순',
  abs_amount_desc: '큰 금액순',
  abs_amount_asc: '작은 금액순',
} satisfies Record<NonNullable<TransactionListParams['sort']>, string>

const TYPES = { 지출: '지출', 수입: '수입', 이체: '이체', income_expense: '수입·지출' }
const SOURCES = { import: '가져오기', manual: '직접 추가' }
const PAYMENT_FORMS = { committed: '약정', ad_hoc: '수시', not_applicable: '해당 없음' }
const ONE_OFF_MODES = { include: '일회성 포함', only: '일회성만', exclude: '일회성 제외' }
const SPEND_SCOPES = { total: '나간 돈', living: '생활지출' }

export const FILTER_OPTIONS = {
  type: TYPES,
  source: SOURCES,
  payment_form: PAYMENT_FORMS,
  adjustability: ADJUSTABILITY_TEXT,
  adjustability_source: ADJUSTABILITY_SOURCE_TEXT,
  commitment_kind: COMMITMENT_KIND_TEXT,
  flow_row: FLOW_ROW_LABELS,
  one_off: ONE_OFF_MODES,
  spend_scope: SPEND_SCOPES,
}

export const ADVANCED_KEYS = [
  'merchant', 'category_minor', 'source', 'payment_method', 'flow_row', 'payment_form', 'commitment_kind',
  'adjustability', 'adjustability_source', 'one_off_event_id', 'one_off', 'spend_scope', 'include_deleted', 'is_edited',
] as const
const FILTER_KEYS = ['search', 'sort', 'type', 'category_major', 'uncategorized_major', 'start_date', 'end_date', ...ADVANCED_KEYS] as const
type FilterKey = (typeof FILTER_KEYS)[number]
export type LedgerFilters = Partial<Record<FilterKey, string>>

export function readLedgerFilters(params: URLSearchParams): LedgerFilters {
  const result: LedgerFilters = {}
  for (const key of FILTER_KEYS) {
    if (params.has(key)) result[key] = params.get(key) ?? ''
  }
  return result
}

export function writeLedgerFilters(params: URLSearchParams, filters: LedgerFilters) {
  for (const key of FILTER_KEYS) {
    const value = filters[key]
    if (value === undefined) params.delete(key)
    else params.set(key, value)
  }
  params.delete('page')
}

export function ownsLedgerOption(options: object, key: string) {
  return Object.prototype.hasOwnProperty.call(options, key)
}

function enumValue<T extends string>(options: Record<T, string>, raw?: string): T | undefined {
  return raw !== undefined && ownsLedgerOption(options, raw) ? raw as T : undefined
}

export function positiveLedgerInteger(value: string | null) {
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

export function isLedgerFlagOn(value?: string) {
  return value === '1' || value === 'true'
}

export function ledgerListParams(filter: LedgerFilters, page: number): TransactionListParams {
  const eventId = Number(filter.one_off_event_id)
  return {
    page,
    per_page: LEDGER_PAGE_SIZE,
    include_summary: true,
    sort: enumValue(LEDGER_SORTS, filter.sort) ?? 'date_desc',
    search: filter.search || undefined,
    merchant: filter.merchant,
    type: enumValue(TYPES, filter.type),
    source: enumValue(SOURCES, filter.source),
    category_major: filter.category_major,
    uncategorized_major: isLedgerFlagOn(filter.uncategorized_major) || undefined,
    category_minor: filter.category_minor,
    payment_method: filter.payment_method || undefined,
    flow_row: enumValue(FLOW_ROW_LABELS, filter.flow_row),
    payment_form: enumValue(PAYMENT_FORMS, filter.payment_form),
    commitment_kind: filter.commitment_kind === '' ? '' : enumValue(COMMITMENT_KIND_TEXT, filter.commitment_kind),
    adjustability: enumValue(ADJUSTABILITY_TEXT, filter.adjustability),
    adjustability_source: enumValue(ADJUSTABILITY_SOURCE_TEXT, filter.adjustability_source),
    spend_scope: enumValue(SPEND_SCOPES, filter.spend_scope),
    one_off: filter.one_off === 'true' ? true : filter.one_off === 'false' ? false : enumValue(ONE_OFF_MODES, filter.one_off),
    one_off_event_id: Number.isSafeInteger(eventId) && eventId > 0 ? eventId : undefined,
    start_date: filter.start_date || undefined,
    end_date: filter.end_date || undefined,
    include_deleted: isLedgerFlagOn(filter.include_deleted) || undefined,
    is_edited: isLedgerFlagOn(filter.is_edited) || undefined,
  }
}
