import { categoryIcon } from '../../ds/categoryIcon'
import { Chips } from '../../ds/layout'
import { SegmentedControl } from '../../ds/SegmentedControl'
import type { TransactionListSummary } from '../../types/transaction'
import { FILTER_OPTIONS, ledgerListParams, type LedgerFilters } from './transactionLedgerQuery'

type TypeCount = TransactionListSummary['type_category_counts'][number]
type TypeChoice = 'all' | keyof typeof FILTER_OPTIONS.type

const LEDGER_TYPES = ['지출', '수입', '이체'] as const
const ALL_CATEGORIES = 'all'
const CHIP_ROW = 'max-sm:no-scrollbar max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pb-0.5 [&>button]:shrink-0'

const total = (counts: Array<{ transaction_count: number }>) => counts.reduce((sum, item) => sum + item.transaction_count, 0)

/** 유형 고르기. 필터 패널의 "거래 유형"과 같은 주소 값을 쓴다. 카테고리는 유형마다 달라 유형을 바꾸면 비운다. */
export function LedgerTypeControl({ applied, onApply }: { applied: LedgerFilters; onApply: (filters: LedgerFilters) => void }) {
  const value: TypeChoice = LEDGER_TYPES.find((type) => type === applied.type) ?? (applied.type === 'income_expense' ? 'income_expense' : 'all')
  const options: Array<{ value: TypeChoice; label: string }> = [
    { value: 'all', label: '모두' },
    ...LEDGER_TYPES.map((type) => ({ value: type, label: FILTER_OPTIONS.type[type] })),
    // 필터 패널이나 예전 주소로 두 유형을 함께 볼 때만 보인다.
    ...(value === 'income_expense' ? [{ value, label: FILTER_OPTIONS.type.income_expense }] : []),
  ]
  return (
    <SegmentedControl ariaLabel="유형 고르기" className="justify-self-start" options={options} value={value}
      onChange={(next) => onApply({ ...applied, type: next === 'all' ? undefined : next, category_major: undefined, category_minor: undefined, uncategorized_major: undefined })} />
  )
}

/** 유형 안의 카테고리별 건수. 누르면 유형과 카테고리가 함께 걸려 적힌 건수와 목록이 같아진다. */
export function LedgerCategoryChips({ counts, typeCounts, applied, onApply }: {
  counts: TypeCount[]
  /** 유형 전체 건수. 나뉜 환불 때문에 카테고리 건수의 합과 다를 수 있다. */
  typeCounts: TransactionListSummary['type_counts']
  applied: LedgerFilters
  onApply: (filters: LedgerFilters) => void
}) {
  const { type } = ledgerListParams(applied, 1)
  const current = applied.category_major
  const single = LEDGER_TYPES.find((name) => name === type)
  const shown = LEDGER_TYPES.filter((name) => type === undefined || type === name || (type === 'income_expense' && name !== '이체'))
  const other = type === undefined ? total(typeCounts.filter((item) => !LEDGER_TYPES.some((name) => name === item.type))) : 0
  return (
    <div className="grid min-w-0 gap-2.5">
      {shown.map((name) => {
        const rows = counts.filter((item) => item.type === name)
        const all = total(typeCounts.filter((item) => item.type === name))
        if (!single && rows.length === 0) return null
        const listed = single && current !== undefined && !rows.some((item) => item.category_major === current)
          ? [...rows, { type: name, category_major: current, transaction_count: 0 }] : rows
        return (
          <div key={name} className="grid min-w-0 gap-1.5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-3">
            {single ? null : <p className="tnum w-16 text-caption text-muted-foreground sm:pt-1.5"><span className="font-semibold text-foreground">{name}</span> {all.toLocaleString('ko-KR')}</p>}
            <Chips
              label={single ? '카테고리로 좁히기' : `${name} 카테고리로 좁히기`}
              className={single ? `${CHIP_ROW} sm:col-span-2` : CHIP_ROW}
              value={!single ? '' : current === undefined ? ALL_CATEGORIES : `=${current}`}
              onChange={(value) => onApply({ ...applied, type: name, category_major: value === ALL_CATEGORIES ? undefined : value.slice(1), category_minor: undefined })}
              options={[
                ...(single ? [{ value: ALL_CATEGORIES, label: '전체', count: all }] : []),
                ...listed.map((item) => ({ value: `=${item.category_major}`, label: item.category_major || '대분류 없음', count: item.transaction_count, icon: categoryIcon(item.category_major) })),
              ]}
            />
          </div>
        )
      })}
      {other > 0 ? <p className="tnum text-caption text-muted-foreground">그 밖의 유형 {other.toLocaleString('ko-KR')}건은 묶음 없이 목록에만 보입니다.</p> : null}
    </div>
  )
}
