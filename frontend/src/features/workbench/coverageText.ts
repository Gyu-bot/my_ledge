import type { ReadPeriodState } from '../../types/readSurface'

/** 서버가 알려 준 자료 범위와 진행 여부만 쓴다. 날짜로 다시 판정하지 않는다. */
export function isPartialMonth(month: ReadPeriodState): boolean {
  return month.transaction_count > 0 && (month.month_status === 'in_progress' || month.data_coverage === 'partial')
}

export function partialMonthText(month: ReadPeriodState): string {
  if (month.data_coverage_reasons?.includes('first_month_starts_mid_month')) return '월 중간부터 기록'
  return '아직 달이 끝나지 않은 기록'
}

export function snapshotGap(days: number | null): string {
  if (days == null) return '거래 기준일과 비교할 수 없음'
  if (days === 0) return '거래 기준일과 같은 날'
  return days > 0 ? `거래 기준일보다 ${days}일 앞` : `거래 기준일보다 ${-days}일 뒤`
}
