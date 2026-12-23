import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Landmark, ShieldCheck, Target, TrendingUp, Wallet, type LucideIcon } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Badge } from '../../ds/Badge'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { Figures, ItemTitle, Notice, PageBody, Panel, Section } from '../../ds/layout'
import { formatNetWon } from '../../ds/format'
import { useReadDataStatus } from '../../hooks/useMetrics'
import { PageHeader } from '../../shell/PageHeader'
import type { ReadDataStatusResponse, SnapshotKindStatus } from '../../types/readSurface'
import { formatDateKo, formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage, sharePct } from '../analysis/text'
import { MonthCoverageLabel } from '../analysis/MonthCoverageLabel'
import { DataTable } from '../spending-analysis/AnalysisPrimitives'
import { CoverageGrid } from './CoverageGrid'
import { snapshotGap } from './coverageText'

type StatusData = ReadDataStatusResponse['data']

const SNAPSHOT: Record<SnapshotKindStatus['kind'], { name: string; icon: LucideIcon }> = {
  assets: { name: '자산', icon: Wallet },
  loans: { name: '대출', icon: Landmark },
  investments: { name: '투자', icon: TrendingUp },
  insurance: { name: '보험', icon: ShieldCheck },
  profile: { name: '신용점수', icon: Target },
}
const RECENT_MONTHS = 12

function reasonPeriods(periods: string[]): string {
  if (periods.length === 0) return ''
  if (periods.length <= 3) return ` (${periods.map(formatPeriodKo).join(', ')})`
  return ` (${formatPeriodKo(periods[0])} 등 ${periods.length}개월)`
}

function Snapshots({ items }: { items: SnapshotKindStatus[] }) {
  return (
    <Section level={3} title="스냅샷 기준일" description="잔액을 찍은 날입니다. 종류마다 날짜가 다를 수 있어 하나로 합치지 않습니다.">
      <Panel><ul>
        {items.map((item) => {
          const kind = SNAPSHOT[item.kind]
          return (
            <li key={item.kind} className="flex items-center justify-between gap-4 border-t border-ui-border px-4 py-3 first:border-t-0 md:px-[18px]">
              <ItemTitle icon={kind.icon} title={kind.name} />
              <div className="tnum text-right">
                <p className="text-label">{item.as_of ? formatDateKo(item.as_of) : '가져온 스냅샷 없음'}</p>
                {item.as_of ? <p className="text-caption text-muted-foreground">{snapshotGap(item.days_before_transaction_as_of)}</p> : null}
              </div>
            </li>
          )
        })}
      </ul></Panel>
    </Section>
  )
}

function Classification({ data }: { data: StatusData }) {
  const c = data.classification
  const rows: Array<{ label: string; value: string; to: string; action: string; left: boolean }> = [
    {
      label: '조정 가능성을 정하지 않은 지출',
      value: `${formatNetWon(c.adjustability_undecided_total)} · ${c.adjustability_undecided_transaction_count}건 · 총지급의 ${sharePct(c.adjustability_undecided_share)}`,
      to: '/cleanup/inbox', action: '지출 분류로', left: c.adjustability_undecided_transaction_count > 0 || c.adjustability_undecided_total !== 0,
    },
    {
      label: '대분류가 없는 지출',
      value: `${formatNetWon(c.uncategorized_expense_total)} · ${c.uncategorized_expense_transaction_count}건`,
      to: '/ledger?uncategorized_major=1', action: '거래 원장으로', left: c.uncategorized_expense_transaction_count > 0,
    },
    {
      label: '할부인데 할부 계획에 연결하지 않은 지출',
      value: `${c.installment_link_unconfirmed_transaction_count}건`,
      to: '/cleanup/installments?tab=links&linked=unlinked&unconfirmed_only=1', action: '할부 연결로', left: c.installment_link_unconfirmed_transaction_count > 0,
    },
    {
      label: '주기를 정하지 않은 정기 지급', value: `${c.commitments_without_cycle}개`,
      to: '/cleanup/recurring', action: '정기 지급 묶음으로', left: c.commitments_without_cycle > 0,
    },
    {
      label: '조정 가능성을 정하지 않은 정기 지급', value: `${c.commitments_without_adjustability}개`,
      to: '/cleanup/recurring', action: '정기 지급 묶음으로', left: c.commitments_without_adjustability > 0,
    },
  ]
  return (
    <Section level={3} title="분류 상태" description="정하지 않은 만큼 분석 값도 불완전합니다. 단위가 달라 서로 더하지 않습니다.">
      <Panel><ul>
        {rows.map((row) => (
          <li key={row.label} className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-t border-ui-border px-4 py-3 text-label first:border-t-0 md:grid-cols-[52px_minmax(0,1fr)_auto_140px] md:px-[18px]">
            <span>{row.left ? <Badge variant="warn">! 남음</Badge> : <Badge>✓ 없음</Badge>}</span>
            <span className="min-w-0">{row.label}</span>
            <span className="tnum col-start-2 text-muted-foreground md:col-start-auto md:text-right">{row.value}</span>
            <span className="col-start-2 md:col-start-auto md:text-right">{row.left ? <Link to={row.to} className="text-accent hover:underline">{row.action}</Link> : null}</span>
          </li>
        ))}
      </ul></Panel>
    </Section>
  )
}

function Periods({ data }: { data: StatusData }) {
  const [all, setAll] = useState(false)
  const periods = [...data.periods].reverse()
  const shown = all ? periods : periods.slice(0, RECENT_MONTHS)
  return (
    <Section level={3} title="달별 분류 상태" description="가져온 달마다 거래 건수와 정하지 않은 지출의 비중입니다."
      action={<Button asChild size="sm" variant="outline"><Link to="/cleanup/inbox">미정 정리하기</Link></Button>}>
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
      <Figures label="자료 범위" items={[
        { label: '거래', value: `${formatDateKo(coverage.transaction_as_of ?? null)}까지`, note: `${formatDateKo(coverage.first_transaction_date ?? null)}부터`, help: '반영된 거래가 덮는 첫날과 마지막 날입니다. 화면의 값은 모두 이 날까지의 기록입니다.' },
        { label: '가져온 달', value: `${coverage.imported_period_count ?? 0}개월`, note: `${data.closed_periods.length}개월 마감${data.in_progress_period ? ` · ${formatPeriodKo(data.in_progress_period)} 진행 중` : ''}` },
        { label: '원화 외 거래', value: `${data.non_krw_transaction_count}건`, note: '모든 합계에서 빠짐', help: '원화가 아닌 거래는 환율로 바꾸지 않고 모든 합계에서 뺍니다.' },
      ]} />
      {status.status !== 'ok' ? (
        <Notice role="note">
          <p className="font-medium">{status.status_label}</p>
          <ul className="list-inside list-disc text-caption">{status.status_reasons.map((reason) => <li key={reason.code}>{reason.label}{reasonPeriods(reason.periods)}</li>)}</ul>
        </Notice>
      ) : null}
      <Section level={3} title="거래가 있는 달" description={<>숫자는 거래 건수입니다. 테두리가 있는 달은 일부만 기록됐습니다.</>}>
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
      <PageHeader title="자료 현황" lead="무엇이 언제까지 기록됐고 어디가 비었는지 봅니다." />
      {status.isLoading ? <Panel className="p-5"><ListSkeleton rows={6} /></Panel>
        : status.error || !status.data ? <Panel className="p-5"><ErrorState message={loadErrorMessage(status.error)} onRetry={() => void status.refetch()} /></Panel>
          : !status.data.data.transaction_coverage.transaction_as_of
            ? <Panel className="p-5"><EmptyState message="아직 가져온 거래가 없습니다. 뱅크샐러드에서 내보낸 파일을 올리면 채워집니다." actionLabel="가져오기로 가기" actionTo="/records/import" /></Panel>
            : <Status status={status.data} />}
    </>
  )
}
