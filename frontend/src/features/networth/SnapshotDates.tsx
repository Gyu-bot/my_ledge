import { formatDateKo } from '../analysis/periods'
import type { SnapshotDatesByKind, SnapshotIntervalsResponse } from '../../types/netWorth'

const KINDS: Array<{ key: keyof SnapshotDatesByKind; label: string; use: string }> = [
  { key: 'assets', label: '자산(순자산)', use: '구간을 정하는 날짜' },
  { key: 'loans', label: '대출', use: '대출 잔액 감소에 씀' },
  { key: 'investments', label: '투자', use: '투자 평가 변동에 씀' },
  { key: 'insurance', label: '보험', use: '대조에 쓰지 않음' },
  { key: 'profile', label: '프로필', use: '대조에 쓰지 않음' },
]

/** 스냅샷 기준일을 종류마다 따로 보인다 (Implentation-plan.md 2.1). 하나로 합치지 않는다. */
export function SnapshotDates({ data }: { data: SnapshotIntervalsResponse }) {
  return (
    <ul aria-label="종류별 스냅샷 날짜" className="border-t border-ui-border text-caption">
      {KINDS.map((kind) => {
        const dates = data.snapshot_dates[kind.key]
        return (
          <li key={kind.key} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b border-ui-border py-2.5">
            <span className="w-28 font-medium">{kind.label}</span>
            <span className="tnum w-10 text-muted-foreground">{dates.length}개</span>
            <span className="tnum">최근 {dates[0] ? formatDateKo(dates[0]) : '없음'}</span>
            <span className="text-muted-foreground">{kind.use}</span>
            {dates.length > 1 ? (
              <details className="basis-full">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">날짜 모두 보기</summary>
                <p className="tnum mt-1 break-words text-muted-foreground">{dates.map(formatDateKo).join(', ')}</p>
              </details>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
