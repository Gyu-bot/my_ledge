import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { Badge } from '../../ds/Badge'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { ItemTitle, PageBody, Panel, Section } from '../../ds/layout'
import { EM_DASH, formatNetWon, formatPct, formatSignedWon } from '../../ds/format'
import { useMonthlyFlow, useMonthProjection, useReadDataStatus } from '../../hooks/useMetrics'
import { useSchemaDocument } from '../../hooks/useSchema'
import { PageHeader } from '../../shell/PageHeader'
import type { MonthlyFlowMonth } from '../../types/metrics'
import type { ReadPeriodState } from '../../types/readSurface'
import type { SchemaRelation } from '../../types/schema'
import { MonthCoverageLabel } from '../analysis/MonthCoverageLabel'
import { formatPeriodKo } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { DataTable } from '../spending-analysis/AnalysisPrimitives'
import { ReferenceProjection } from './ReferenceProjection'
import { orderViews, transactionColumns, viewText } from './referenceText'

const FIRST_VIEWS = 10
const FIRST_MONTHS = 6
const won = (value: number | null | undefined) => (value == null ? EM_DASH : formatNetWon(value))

function Values({ month }: { month: MonthlyFlowMonth | undefined }) {
  const running = month?.month_status === 'in_progress'
  const items = month ? [
    { label: '수입', value: won(month.income_total), note: '수입 거래 합계' },
    { label: '순지출', value: won(month.total_outflow), note: `환불을 뺀 지출 · 대출 상환 ${won(month.committed_loan_total)} 포함` },
    { label: '순현금흐름', value: month.residual == null ? EM_DASH : formatSignedWon(month.residual), note: '수입 − 순지출' },
    { label: '잔여율', value: formatPct(month.residual_rate == null ? null : month.residual_rate * 100), note: running ? '진행 중인 달에는 내지 않음' : '잔여 ÷ 수입' },
  ] : []
  return (
    <Section level={3} title="외부에서 읽는 값" description={month
      ? `외부 에이전트가 이 화면과 같은 값을 읽습니다. ${formatPeriodKo(month.period)} ${running ? '진행 중 기록' : '마감'} 기준입니다.`
      : '외부 에이전트가 이 화면과 같은 값을 읽습니다.'}>
      <Panel>
        {month ? <dl className="grid grid-cols-2 gap-4 px-4 py-[18px] md:px-[18px] xl:grid-cols-4">
          {items.map((item) => <div key={item.label} className="min-w-0"><dt className="text-caption text-muted-foreground">{item.label}</dt><dd className="tnum text-title font-medium">{item.value}</dd><dd className="tnum text-caption text-muted-foreground">{item.note}</dd></div>)}
        </dl> : <EmptyState message="아직 읽을 값이 없습니다" />}
      </Panel>
    </Section>
  )
}

function Months({ flow, periods }: { flow: MonthlyFlowMonth[]; periods: ReadPeriodState[] }) {
  const [all, setAll] = useState(false)
  const items = [...flow].reverse()
  const shown = all ? items : items.slice(0, FIRST_MONTHS)
  const empty = periods.filter((month) => month.data_coverage === 'no_transactions_observed')
  return (
    <Section level={3} title="월별 현금흐름" help="달이 끝났는지와 자료가 다 있는지는 다릅니다. 달 전체를 덮는 자료도 빠진 거래가 없다는 뜻은 아닙니다.">
      <Panel className="px-1 py-2 md:px-2">
        {shown.length ? <DataTable label="월별 현금흐름" headers={['달', '수입', '총지급', '대출 원리금', '조정 가능 지출', '잔여']} rows={shown.map((item) => ({
          key: item.period,
          cells: [
            <span key="month">{formatPeriodKo(item.period)}{item.month_status === 'in_progress' ? <Badge className="ml-1.5">진행 중</Badge> : <MonthCoverageLabel month={periods.find((month) => month.period === item.period)} />}</span>,
            won(item.income_total), won(item.total_outflow), won(item.committed_loan_total), won(item.adjustable_spend), won(item.residual),
          ],
        }))} /> : <EmptyState message="기록이 없습니다" />}
        {empty.map((month) => <p key={month.period} className="px-3 py-1 text-caption text-muted-foreground">{formatPeriodKo(month.period)}<MonthCoverageLabel month={month} /></p>)}
        {items.length > FIRST_MONTHS ? <div className="px-3 pt-2"><Button size="sm" variant="outline" aria-expanded={all} onClick={() => setAll((open) => !open)}>{all ? '최근 6개월만 보기' : `${items.length}개월 모두 보기`}</Button></div> : null}
      </Panel>
    </Section>
  )
}

function Views({ views }: { views: SchemaRelation[] }) {
  const [all, setAll] = useState(false)
  const items = orderViews(views)
  const shown = all ? items : items.slice(0, FIRST_VIEWS)
  return (
    <Section level={3} title="읽기 전용 뷰" description={`모두 ${items.length}개입니다. 외부에서는 표보다 뷰를 먼저 읽습니다.`}
      action={items.length > FIRST_VIEWS ? <Button size="sm" variant="outline" aria-expanded={all} onClick={() => setAll((open) => !open)}>{all ? '접기' : '모두 보기'}</Button> : null}>
      <Panel>
        {shown.length ? <ul className="grid gap-px bg-ui-border md:grid-cols-2">
          {shown.map((view) => {
            const text = viewText(view)
            return (
              <li key={view.name} className="grid min-w-0 content-start gap-2 bg-card px-4 py-3 md:px-[18px]">
                <div className="flex items-center justify-between gap-3"><ItemTitle icon={text.icon} title={text.label} sub={text.note} /><Badge variant={view.recommended_for_ai ? 'accent' : 'neutral'}>{view.recommended_for_ai ? '권장' : '일반'}</Badge></div>
                <details className="min-w-0 pl-12 text-caption text-muted-foreground">
                  <summary className="cursor-pointer break-all">{text.label === view.name ? null : <code>{view.name}</code>} 열 {view.columns.length}개</summary>
                  <p className="mt-1 break-words font-mono text-micro">{view.columns.map((column) => column.name).join(', ')}</p>
                </details>
              </li>
            )
          })}
          {shown.length % 2 ? <li aria-hidden="true" className="hidden bg-card md:block" /> : null}
        </ul> : <EmptyState message="뷰 정보가 없습니다" />}
      </Panel>
    </Section>
  )
}

function Columns({ tables }: { tables: SchemaRelation[] | undefined }) {
  const columns = transactionColumns(tables)
  if (columns.length === 0) return null
  return (
    <Section level={3} title="거래 표의 주요 열">
      <Panel><dl>
        {columns.map((column) => (
          <div key={column.name} className="grid grid-cols-[minmax(0,1fr)_62px] gap-x-3 border-t border-ui-border px-4 py-2.5 text-label first:border-t-0 md:grid-cols-[190px_62px_minmax(0,1fr)] md:px-[18px]">
            <dt className="break-all font-mono text-caption">{column.name}</dt>
            <dd className="text-caption text-muted-foreground">{column.type}</dd>
            <dd className="col-span-2 md:col-span-1">{column.note}</dd>
          </div>
        ))}
      </dl></Panel>
    </Section>
  )
}

/** 데이터 사전 (자료) — 외부에서 읽는 값, 뷰, 열의 뜻. */
export function ReferencePage() {
  const flow = useMonthlyFlow()
  const forecast = useMonthProjection()
  const status = useReadDataStatus()
  const schema = useSchemaDocument()
  const queries = [flow, forecast, status, schema]
  const failed = queries.find((query) => query.isError)
  const months = flow.data?.items ?? []
  const month = [...months].reverse().find((item) => item.month_status === 'closed') ?? months[months.length - 1]
  const undecided = status.data?.data.classification.adjustability_undecided_transaction_count ?? 0

  return (
    <>
      <PageHeader title="데이터 사전" lead="이 장부를 밖에서 읽을 때 쓰는 값과 이름의 뜻입니다." />
      {queries.some((query) => query.isLoading) ? <Panel className="p-5"><ListSkeleton rows={6} /></Panel>
        : failed ? <Panel className="p-5"><ErrorState message={loadErrorMessage(failed.error)} onRetry={() => queries.forEach((query) => void query.refetch())} /></Panel>
          : (
            <PageBody>
              <Values month={month} />
              <ReferenceProjection projection={forecast.data?.data} />
              <Months flow={months} periods={status.data?.data.periods ?? []} />
              <Views views={schema.data?.views ?? []} />
              <Columns tables={schema.data?.tables} />
              <Section level={3} title="함께 보는 화면" description={`조정 가능성을 정하지 않은 거래가 ${undecided.toLocaleString('ko-KR')}건 있습니다. 정하지 않은 만큼 분류별 값도 불완전합니다.`}
                help="엑셀의 현금흐름현황 표는 가져온 거래의 합계와 맞는지 비교할 때만 읽고 저장하지 않습니다. 맞지 않아도 가져오기는 계속됩니다. 가져온 결과와 원본 파일을 견주어 확인하세요.">
                <div className="flex flex-wrap gap-2">
                  {[['/cleanup/inbox', '지출 분류'], ['/analysis', '지출 분석'], ['/commitments', '약정'], ['/records/import', '가져온 결과']].map(([to, label]) => <Button key={to} asChild size="sm" variant="outline"><Link to={to}>{label}</Link></Button>)}
                </div>
              </Section>
            </PageBody>
          )}
    </>
  )
}
