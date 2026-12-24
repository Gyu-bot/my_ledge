import type { NetWorthMonth } from '../../types/netWorth'
import { formatDateKo } from '../analysis/periods'

const monthNumber = (period: string) => Number(period.slice(5))

/** 묶인 달은 "7~8월"처럼 적는다. sameYear와 해가 같으면 연도를 뺀다. */
export function monthName(month: NetWorthMonth, sameYear?: string): string {
  const first = month.covers_periods[0] ?? month.period
  const [startYear, endYear] = [first.slice(0, 4), month.period.slice(0, 4)]
  const year = endYear === sameYear ? '' : sameYear ? `${endYear.slice(2)}년 ` : `${endYear}년 `
  if (first === month.period) return `${year}${monthNumber(month.period)}월`
  if (startYear === endYear) return `${year}${monthNumber(first)}~${monthNumber(month.period)}월`
  return sameYear
    ? `${startYear.slice(2)}년 ${monthNumber(first)}월~${endYear.slice(2)}년 ${monthNumber(month.period)}월`
    : `${startYear}년 ${monthNumber(first)}월~${endYear}년 ${monthNumber(month.period)}월`
}

/** 스냅샷이 월말과 멀면 그 사실을 적는다. 기준 일수는 응답의 값을 쓴다. */
export function monthEndNotes(month: NetWorthMonth, farDays: number): string[] {
  if (!month.far_from_month_end) return []
  return ([['시작', month.start_snapshot_date, month.start_days_before_month_end], ['끝', month.end_snapshot_date, month.end_days_before_month_end]] as const)
    .filter(([, , days]) => days > farDays)
    .map(([side, date, days]) => `${side} 스냅샷(${formatDateKo(date)})이 월말보다 ${days}일 앞입니다.`)
}
