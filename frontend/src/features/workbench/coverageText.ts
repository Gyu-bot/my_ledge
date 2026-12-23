import type { ReadPeriodState } from '../../types/readSurface'

/** 서버가 알려 준 자료 범위와 진행 여부만 쓴다. 날짜로 다시 판정하지 않는다. */
export function isPartialMonth(month: ReadPeriodState): boolean {
  return month.transaction_count > 0 && (month.month_status === 'in_progress' || month.data_coverage === 'partial')
}

export function partialMonthText(month: ReadPeriodState): string {
  if (month.data_coverage_reasons?.includes('first_month_starts_mid_month')) return '월 중간부터 기록'
  return '아직 달이 끝나지 않은 기록'
}
