import { InfoTooltip } from '../components/ui/info-tooltip'
import type { ReactNode } from 'react'
import { ChevronDown, Lock, Upload } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '../components/ui/popover'
import { HygieneItems } from '../features/data/HygieneItems'
import { loadErrorMessage, sharePct } from '../features/analysis/text'
import { useReadDataStatus, useReadHygieneSummary } from '../hooks/useMetrics'
import type { SnapshotAsOf } from '../types/metrics'

const snapshotLabels: Record<keyof SnapshotAsOf, string> = {
  assets: '자산', loans: '대출', investments: '투자', insurance: '보험', profile: '프로필',
}

export function LedgerStatusBar({ hasWrite, mobileTheme }: { hasWrite: boolean; mobileTheme: ReactNode }) {
  const status = useReadDataStatus()
  const hygiene = useReadHygieneSummary()
  const snapshots = (Object.keys(snapshotLabels) as Array<keyof SnapshotAsOf>).map((kind) => ({
    kind, date: status.data?.data.snapshots.find((snapshot) => snapshot.kind === kind)?.as_of ?? null,
  }))
  const dates = [...new Set(snapshots.flatMap(({ date }) => date ? [date] : []))].sort()
  const dataPlaceholder = status.isLoading ? '조회 중' : status.error ? '조회 실패' : '없음'
  const active = hygiene.data?.data.items.filter((item) => item.count > 0).length
  const hygieneLabel = active != null ? `${active}개 유형` : hygiene.error ? '조회 실패' : '조회 중'
  return (
    <section aria-label="상단 자료 현황" className="sticky top-0 z-30 shrink-0 border-b border-border-subtle bg-bg-surface">
      <div className="mx-auto flex min-h-11 max-w-content flex-wrap items-center gap-2 px-2.5 py-1 text-[10px] leading-tight md:h-11 md:flex-nowrap md:px-4 lg:text-xs xl:gap-3 xl:px-6">
        <div className="grid shrink-0 gap-0.5 whitespace-nowrap lg:flex lg:items-center lg:gap-1">
          <span className="text-muted-foreground">거래 기준일</span>{' '}
          <strong className="tnum">{status.data?.data.transaction_coverage.transaction_as_of ?? dataPlaceholder}</strong>
        </div>
        <Popover>
          <PopoverTrigger className="grid shrink-0 justify-items-start gap-0.5 whitespace-nowrap rounded px-0.5 py-1 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:flex lg:items-center lg:gap-1">
            <span className="text-muted-foreground">스냅샷 기준일</span>{' '}
            <span className="flex items-center gap-0.5">
              <strong className="tnum">{dates[dates.length - 1] ?? dataPlaceholder}</strong>
              {dates.length > 1 ? <span className="font-semibold text-warn">상이</span> : null}
              <ChevronDown size={12} aria-hidden="true" className="hidden lg:block" />
            </span>
          </PopoverTrigger>
          <PopoverContent aria-label="종류별 스냅샷 기준일" align="start" className="w-56">
            <p className="mb-2 text-sm font-semibold">종류별 스냅샷 기준일</p>
            {status.error ? <p className="text-xs text-warn">{loadErrorMessage(status.error)}</p> : (
              <dl className="space-y-1 text-xs">
                {snapshots.map(({ kind, date }) => (
                  <div key={kind} className="flex justify-between gap-3"><dt>{snapshotLabels[kind]}</dt><dd className="tnum">{date ?? dataPlaceholder}</dd></div>
                ))}
              </dl>
            )}
          </PopoverContent>
        </Popover>
        <div className="grid shrink-0 gap-0.5 whitespace-nowrap lg:flex lg:items-center lg:gap-1" title="전체 기간 · 금액 기준">
          <span className="text-muted-foreground">미정 비중</span>{' '}
          <strong className="tnum">{status.error ? '조회 실패' : sharePct(status.data?.data.classification.adjustability_undecided_share)}</strong>
        </div>
        <Popover>
          <PopoverTrigger aria-label={`정리할 항목 ${hygieneLabel}`} title={`정리할 항목 ${hygieneLabel}`} className="shrink-0 whitespace-nowrap rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <Badge variant={active ? 'warn' : 'outline'} className="min-h-7 shrink-0 items-center whitespace-nowrap px-2 text-[inherit] leading-tight">
              <span className="sm:hidden">정리 {active ?? (hygiene.error ? '실패' : '…')}</span>
              <span className="hidden sm:inline">정리할 항목 <strong>{hygieneLabel}</strong></span>
            </Badge>
          </PopoverTrigger>
          <PopoverContent aria-label="정리할 항목" align="end" className="flex max-h-[min(70dvh,32rem,var(--radix-popover-content-available-height))] w-[29rem] flex-col overflow-hidden p-0"
            onOpenAutoFocus={(event) => {
              // Focus the panel, not the first explanation, when opening the list.
              event.preventDefault()
              if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
            }}>
            <div className="shrink-0 px-3 pt-3">
              <div className="flex items-center gap-1"><h2 className="text-sm font-semibold">정리할 항목</h2><InfoTooltip label="정리할 항목" content="항목별 단위가 다르고 같은 거래가 여러 유형에 포함될 수 있습니다." /></div>
            </div>
            <div className="min-h-0 overflow-y-auto px-3 pb-3 pt-2">
              {hygiene.error ? <p className="text-xs text-warn">{loadErrorMessage(hygiene.error)}</p>
                : hygiene.data ? <HygieneItems items={hygiene.data.data.items} inPopover />
                  : <p className="text-xs text-muted-foreground">조회 중</p>}
            </div>
            <footer className="shrink-0 border-t border-ui-border bg-popover px-3 py-2">
              <PopoverClose asChild>
                <Link to="/data/inbox" className="inline-flex rounded-sm text-sm font-medium text-transfer hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">데이터 정리 센터 열기 →</Link>
              </PopoverClose>
            </footer>
          </PopoverContent>
        </Popover>
        <div className="ml-auto flex shrink-0 items-center gap-1 lg:gap-1.5">
          {!hasWrite ? <Badge variant="warn" className="items-center gap-1 px-1 text-[inherit] lg:px-2" title="읽기 전용"><Lock size={11} aria-hidden="true" /><span className="sr-only lg:not-sr-only">읽기 전용</span></Badge> : null}
          <Button asChild variant="outline" size="sm" className="min-h-7 px-1.5 text-[inherit] lg:px-2.5">
            <Link to="/data/import" aria-label="엑셀 업데이트" title="엑셀 업데이트"><Upload size={13} aria-hidden="true" /><span className="hidden lg:inline">엑셀 업데이트</span></Link>
          </Button>
          <div className="md:hidden">{mobileTheme}</div>
        </div>
      </div>
    </section>
  )
}
