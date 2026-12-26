import { CalendarRange, Database, Landmark, ListChecks, Receipt, Repeat, Scale, Store, TrendingUp, Wallet, type LucideIcon } from 'lucide-react'
import type { SchemaRelation } from '../../types/schema'

export interface ViewText { label: string; note: string; icon: LucideIcon }

/** 읽기 전용 뷰의 우리말 이름. 앞에 있을수록 먼저 보인다. */
const VIEW_TEXT: Record<string, ViewText> = {
  vw_monthly_flow_summary: { label: '월별 흐름 합계', note: '달마다 들어온 돈, 나간 돈, 남은 돈', icon: TrendingUp },
  vw_monthly_flow: { label: '월별 흐름 항목', note: '흐름 표의 줄마다 한 행', icon: TrendingUp },
  vw_spend_cube: { label: '지출 나눠 보기', note: '달·카테고리·거래처·성격별 순지출', icon: Receipt },
  vw_metric_as_of: { label: '자료 기준일', note: '거래와 스냅샷이 덮는 마지막 날', icon: CalendarRange },
  vw_metric_transactions: { label: '합계에 쓰는 거래', note: '지우거나 합친 거래를 뺀 목록', icon: Receipt },
  vw_metric_flow_lines: { label: '거래별 흐름 줄', note: '거래 하나가 흐름 표의 어느 줄인지', icon: Receipt },
  vw_transaction_nature: { label: '지출 성격', note: '약정 여부와 조정 가능성', icon: ListChecks },
  vw_net_worth_snapshots: { label: '순자산 기록', note: '스냅샷 날짜마다 자산, 부채, 순자산', icon: Scale },
  vw_snapshot_kind_totals: { label: '대출·투자 합계', note: '스냅샷 날짜마다 종류별 합계', icon: Scale },
  vw_asset_snapshot_canonical: { label: '자산 스냅샷', note: '쓸 수 있는 때로 나눈 자산과 대출 잔액', icon: Wallet },
  vw_loan_account_canonical: { label: '대출 계좌 구조', note: '계좌, 상환 방식, 만기', icon: Landmark },
  vw_loan_repayment_monthly: { label: '대출 상환 월별', note: '대출 계좌별 상환 거래 합계', icon: Landmark },
  vw_transfer_purpose: { label: '이체 목적', note: '저축, 투자, 계좌 간 이동, 카드결제대금, 대출 원금 상환', icon: Wallet },
  vw_income_monthly_by_category: { label: '월별 수입 카테고리', note: '급여와 그 밖의 수입', icon: Wallet },
  vw_category_monthly_spend: { label: '월별 카테고리 지출', note: '환불을 뺀 달별 합계', icon: Receipt },
  vw_merchant_monthly_baseline: { label: '거래처별 이전 평균', note: '앞선 석 달과 비교한 거래처 지출', icon: Store },
  vw_monthly_cashflow: { label: '월별 현금흐름', note: '달마다 수입, 지출, 대출 상환, 이체', icon: TrendingUp },
  vw_transactions_effective: { label: '거래 읽기', note: '고친 카테고리를 먼저 쓴 거래 목록', icon: Receipt },
  vw_metric_refund_allocations: { label: '환불 짝', note: '구매와 환불을 이은 금액', icon: Repeat },
  vw_metric_excluded_currency: { label: '원화 외 거래', note: '합계에서 뺀 외화 거래', icon: Receipt },
  vw_unclassified_work_queue: { label: '정리할 거래', note: '아직 정하지 않은 거래', icon: ListChecks },
  vw_fixed_cost_monthly_summary: { label: '월별 대출 외 지출', note: '옛 뷰. 지출 합계만 남음', icon: Receipt },
  vw_true_spendable_monthly: { label: '월별 수입과 상환', note: '옛 뷰. 수입과 대출 상환만 남음', icon: Wallet },
}
const ORDER = Object.keys(VIEW_TEXT)

export function viewText(view: SchemaRelation): ViewText {
  return VIEW_TEXT[view.name] ?? { label: view.name, note: '이름을 붙이지 않은 뷰', icon: Database }
}

export function orderViews(views: SchemaRelation[]): SchemaRelation[] {
  const rank = (name: string) => (ORDER.includes(name) ? ORDER.indexOf(name) : ORDER.length)
  return [...views].sort((a, b) => rank(a.name) - rank(b.name))
}

const COLUMN_NOTES: Array<[name: string, note: string]> = [
  ['date', '거래일'],
  ['type', '가져온 유형. 수입, 지출, 이체'],
  ['type_user', '직접 고친 유형. 있으면 먼저 씀'],
  ['amount', '원 단위. 지출은 음수이고 환불은 양수'],
  ['merchant', '분석용으로 정리한 거래처'],
  ['description', '가져온 원문'],
  ['category_major', '가져온 대분류'],
  ['category_major_user', '직접 고친 대분류. 있으면 먼저 씀'],
  ['memo', '직접 쓴 메모'],
  ['is_deleted', '지운 거래. 분석에서 뺌'],
  ['merged_into_id', '다른 거래로 합친 거래. 분석에서 뺌'],
]

function typeText(type: string): string {
  if (type.startsWith('VARCHAR') || type === 'TEXT') return '글자'
  if (type === 'INTEGER' || type === 'BIGINT') return '정수'
  if (type === 'BOOLEAN') return '참/거짓'
  if (type === 'DATE') return '날짜'
  return type
}

/** 스키마에 실제로 있는 열만 보인다. */
export function transactionColumns(tables: SchemaRelation[] | undefined) {
  const columns = tables?.find((table) => table.name === 'transactions')?.columns ?? []
  return COLUMN_NOTES.flatMap(([name, note]) => {
    const column = columns.find((item) => item.name === name)
    return column ? [{ name, note, type: typeText(column.type) }] : []
  })
}
