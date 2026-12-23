import { CalendarDays, Lock, Upload } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '../components/ui/popover'
import { loadErrorMessage } from '../features/analysis/text'
import { useReadDataStatus } from '../hooks/useMetrics'
import type { SnapshotAsOf } from '../types/metrics'

const snapshotLabels: Record<keyof SnapshotAsOf, string> = {
  assets: '자산', loans: '대출', investments: '투자', insurance: '보험', profile: '프로필',
}

/** "12월 12일" — 연도는 펼치면 보인다. */
function monthDay(date: string): string {
  return `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`
}

/** 어디까지 기록됐는지. 누르면 종류별 기준일과 가져오기로 이어진다. */
export function HeaderStatus({ hasWrite }: { hasWrite: boolean }) {
  const status = useReadDataStatus()
  const asOf = status.data?.data.transaction_coverage.transaction_as_of ?? null
  const placeholder = status.isLoading ? '조회 중' : status.error ? '조회 실패' : '없음'
  const snapshots = (Object.keys(snapshotLabels) as Array<keyof SnapshotAsOf>).map((kind) => ({
    kind, date: status.data?.data.snapshots.find((snapshot) => snapshot.kind === kind)?.as_of ?? null,
  }))

  return (
    <section aria-label="자료 현황" className="flex items-center gap-2">
      {!hasWrite ? <Badge variant="warn"><Lock size={12} aria-hidden="true" />읽기 전용</Badge> : null}
      <Popover>
        <PopoverTrigger className="tnum inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-md border border-ui-border bg-card px-2.5 text-label hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
          {asOf ? `${monthDay(asOf)}까지 기록` : `거래 기준일 ${placeholder}`}
        </PopoverTrigger>
        <PopoverContent aria-label="어디까지 기록됐나" align="end" className="flex max-h-[min(78dvh,var(--radix-popover-content-available-height))] w-64 flex-col gap-4 overflow-y-auto p-4"
          onOpenAutoFocus={(event) => {
            // 설명 버튼이 아니라 판 자체에 초점을 둔다.
            event.preventDefault()
            if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
          }}>
          <h2 className="text-section">어디까지 기록됐나</h2>
          {status.error ? <p className="text-caption text-warn">{loadErrorMessage(status.error)}</p> : (
            <dl className="tnum grid gap-1.5 text-label">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">거래</dt><dd>{asOf ?? placeholder}</dd></div>
              {snapshots.map(({ kind, date }) => (
                <div key={kind} className="flex justify-between gap-3"><dt className="text-muted-foreground">{snapshotLabels[kind]}</dt><dd>{date ?? placeholder}</dd></div>
              ))}
            </dl>
          )}
          <footer className="flex flex-wrap gap-2 border-t border-ui-border pt-3">
            <PopoverClose asChild><Button asChild variant="outline" size="sm"><Link to="/records/import"><Upload size={14} aria-hidden="true" />엑셀 업데이트</Link></Button></PopoverClose>
          </footer>
        </PopoverContent>
      </Popover>
    </section>
  )
}
