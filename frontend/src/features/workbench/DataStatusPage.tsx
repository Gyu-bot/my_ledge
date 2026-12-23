import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { Badge } from '../../ds/Badge'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { PageBody, Panel, Section } from '../../ds/layout'
import { formatNetWon } from '../../ds/format'
import { useReadDataStatus } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import type { ReadDataStatusResponse, SnapshotKindStatus } from '../../types/readSurface'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage, sharePct } from '../analysis/text'
import { MonthCoverageLabel } from '../analysis/MonthCoverageLabel'
import { DataTable } from '../spending-analysis/AnalysisPrimitives'
import { CoverageGrid } from './CoverageGrid'

type StatusData = ReadDataStatusResponse['data']

const SNAPSHOT_TEXT: Record<SnapshotKindStatus['kind'], string> = { assets: '자산', loans: '대출', investments: '투자', insurance: '보험', profile: '신용점수' }
const RECENT_MONTHS = 12

function Snapshots({ items }: { items: SnapshotKindStatus[] }) {
  return (
    <Section level={3} title="스냅샷 기준일" help="잔액을 찍은 날입니다. 종류마다 날짜가 다를 수 있습니다.">
      <Panel><ul>
        {items.map((item) => (
          <li key={item.kind} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 border-t border-ui-border px-4 py-2.5 text-label first:border-t-0 md:px-[18px]">
            <span>{SNAPSHOT_TEXT[item.kind]}</span>
            <span className="tnum text-right">{item.as_of ? formatDateKo(item.as_of) : '가져온 스냅샷 없음'}</span>
          </li>
        ))}
      </ul></Panel>
    </Section>
  )
}

function Classification({ data }: { data: StatusData }) {
  const c = data.classification
  const rows: Array<{ label: string; value: string; to: string; action: string; left: boolean }> = [
    {
      label: '조정 가능성을 정하지 않은 지출',
      value: `${formatNetWon(c.adjustability_undecided_total)}, ${c.adjustability_undecided_transaction_count}건, 나간 돈의 ${sharePct(c.adjustability_undecided_share)}`,
      to: '/cleanup/inbox', action: '분류하기', left: c.adjustability_undecided_transaction_count > 0 || c.adjustability_undecided_total !== 0,
    },
    {
      label: '대분류가 없는 지출',
      value: `${formatNetWon(c.uncategorized_expense_total)}, ${c.uncategorized_expense_transaction_count}건`,
      to: '/ledger?uncategorized_major=1', action: '거래 보기', left: c.uncategorized_expense_transaction_count > 0,
    },
    {
      label: '할부인데 할부 계획에 연결하지 않은 지출',
      value: `${c.installment_link_unconfirmed_transaction_count}건`,
      to: '/cleanup/installments?tab=links&linked=unlinked&unconfirmed_only=1', action: '연결하기', left: c.installment_link_unconfirmed_transaction_count > 0,
    },
    {
      label: '주기를 정하지 않은 정기 지급', value: `${c.commitments_without_cycle}개`,
      to: '/cleanup/recurring', action: '정하기', left: c.commitments_without_cycle > 0,
    },
    {
      label: '조정 가능성을 정하지 않은 정기 지급', value: `${c.commitments_without_adjustability}개`,
      to: '/cleanup/recurring', action: '정하기', left: c.commitments_without_adjustability > 0,
    },
  ]
  const left = rows.filter((row) => row.left)
  return (
    <Section level={3} title="정할 것" help="정하지 않은 만큼 분석 값도 불완전합니다.">
      <Panel>{left.length === 0 ? <p className="p-5 text-label text-muted-foreground">정하지 않은 것이 없습니다.</p> : <ul>
        {left.map((row) => (
          <li key={row.label} className="grid items-center gap-x-4 gap-y-1 border-t border-ui-border px-4 py-3 text-label first:border-t-0 md:grid-cols-[minmax(0,1fr)_auto_104px] md:px-[18px]">
            <span className="min-w-0">{row.label}</span>
            <span className="tnum text-muted-foreground md:text-right">{row.value}</span>
            <Link to={row.to} aria-label={`${row.label} ${row.action}`} className="w-fit font-medium text-accent hover:underline md:justify-self-end">{row.action}</Link>
          </li>
        ))}
      </ul>}</Panel>
    </Section>
  )
}

function Periods({ data }: { data: StatusData }) {
  const [all, setAll] = useState(false)
  const periods = [...data.periods].reverse()
  const shown = all ? periods : periods.slice(0, RECENT_MONTHS)
  return (
    <Section level={3} title="달별 분류 상태">
      <Panel className="px-1 py-2 md:px-2">
        <DataTable label="달별 자료 상태" headers={['달', '거래', '나간 돈', '미정 비중']} rows={shown.map((period) => ({
          key: period.period,
          cells: [
            <span key="month">{formatPeriodKo(period.period)}{period.transaction_count === 0 ? null : period.month_status === 'in_progress' ? <Badge className="ml-1.5">진행 중</Badge> : <MonthCoverageLabel month={period} />}</span>,
            period.transaction_count === 0 ? <Badge key="count" variant="warn">! 0건</Badge> : `${period.transaction_count}건`,
            formatNetWon(period.total_outflow),
            sharePct(period.adjustability_undecided_share),
          ],
        }))} />
        {periods.length > RECENT_MONTHS ? <div className="px-3 pt-2"><Button size="sm" variant="outline" aria-expanded={all} onClick={() => setAll((open) => !open)}>{all ? '최근 12개월만 보기' : `${periods.length}개월 모두 보기`}</Button></div> : null}
      </Panel>
    </Section>
  )
}

function Status({ status }: { status: ReadDataStatusResponse }) {
  const data = status.data
  const coverage = data.transaction_coverage
  return (
    <PageBody>
      <Section level={3} title="거래가 있는 달" description={`${formatDateKo(coverage.first_transaction_date ?? null)}부터 ${formatDateKo(coverage.transaction_as_of ?? null)}까지${data.non_krw_transaction_count > 0 ? `, 원화 외 거래 ${data.non_krw_transaction_count}건은 합계에서 뺌` : ''}`} help="칸의 숫자는 거래 건수입니다.">
        <Panel className="grid gap-3 p-3 md:p-[22px]">
          <CoverageGrid periods={data.periods} />
          {data.coverage_gaps.length > 0 ? <p className="text-caption text-warn">! 거래가 0건인 달: {data.coverage_gaps.map((gap) => formatPeriodKo(gap.period)).join(', ')}. 내보낸 파일에서 빠졌는지 확인하세요.</p> : null}
        </Panel>
      </Section>
      <Snapshots items={data.snapshots} />
      <Classification data={data} />
      <Periods data={data} />
    </PageBody>
  )
}

/** 자료 현황 (Q6) — 무엇을 가져왔고, 언제까지의 자료이며, 어디가 비었고, 분류는 얼마나 되었나. */
export function DataStatusPage() {
  const status = useReadDataStatus()
  return (
    <>
      <PageHeader title="자료 현황" />
      {status.isLoading ? <Panel className="p-5"><ListSkeleton rows={6} /></Panel>
        : status.error || !status.data ? <Panel className="p-5"><ErrorState message={loadErrorMessage(status.error)} onRetry={() => void status.refetch()} /></Panel>
          : !status.data.data.transaction_coverage.transaction_as_of
            ? <Panel className="p-5"><EmptyState message="아직 가져온 거래가 없습니다." actionLabel="파일 가져오기" actionTo="/records/import" /></Panel>
            : <Status status={status.data} />}
    </>
  )
}
