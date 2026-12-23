import { useState } from 'react'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { formatNetWon } from '../../ds/format'
import { Panel, Section } from '../../ds/layout'
import { useSpendCube } from '../../hooks/useMetrics'
import { cn } from '../../lib/utils'
import type { MonthlyFlowMonth } from '../../types/metrics'
import { AmountDrilldown, type DrillTarget } from '../analysis/AmountDrilldown'
import { COMMITMENT_KIND_LABELS, type FlowMeasureKey } from '../analysis/flowMeasures'
import { loadErrorMessage } from '../analysis/text'

const KIND_MEASURE: Record<string, FlowMeasureKey> = {
  loan: 'committed_loan_total',
  installment: 'committed_installment_total',
  recurring: 'committed_recurring_total',
}

const KIND_COLOR: Record<string, string> = { loan: 'var(--ds-chart-1)', recurring: 'var(--ds-cell-past)', installment: 'var(--ds-cell-rest)' }
const colorOf = (kind: string | null) => kind ? KIND_COLOR[kind] ?? 'var(--ds-chart-other)' : 'var(--ds-chart-2)'

function adHocTarget(month: MonthlyFlowMonth, amount: number): DrillTarget {
  return {
    kind: 'cube',
    period: month.period,
    monthStatus: month.month_status,
    label: '약정이 아닌 지출 (수시·미정)',
    amount,
    filters: { payment_form: 'ad_hoc' },
    formula: '대출·할부·정기 지급에 속하지 않는 지출의 합계 = 수시 지출(보호 + 조정 가능) + 미정',
    includes: [
      '삭제·병합되었거나 새 거래로 대체된 거래는 빼고, 남아 있는 원화 지출만 셉니다.',
      '환불은 환불이 기록된 달에서 지출을 줄입니다.',
    ],
    excludes: ['대출 원리금, 할부 회차, 등록한 정기 지급은 빠집니다.', '수입과 이체는 넣지 않습니다.'],
  }
}

/**
 * 기존 할부 회차를 뺀 지출 (T058 완료 기준). 읽기 색인(/read/index)에 적힌 정의 그대로:
 * 월 흐름표의 총지급 − 할부 회차, 구성은 지출 큐브 group_by=commitment_kind.
 */
export function NewPurchaseCard({ month }: { month: MonthlyFlowMonth | null }) {
  const [open, setOpen] = useState<string | null>(null)
  const cube = useSpendCube(month ? { start_period: month.period, end_period: month.period, group_by: ['commitment_kind'], limit: 10 } : null)

  const intro = { title: '할부를 빼고 보면', className: 'content-start', description: '이미 정해진 할부 회차를 뺀 이 달 지출입니다.' }
  if (!month) return <Section {...intro}><Panel className="p-5 text-label text-muted-foreground">이 달은 자료가 없습니다.</Panel></Section>

  const withoutInstallment = month.total_outflow - month.committed_installment_total
  const order = [null, 'loan', 'recurring', 'installment']
  const rows = [...(cube.data?.rows ?? [])].sort((a, b) => order.indexOf(a.commitment_kind) - order.indexOf(b.commitment_kind))
  const barTotal = rows.reduce((sum, row) => sum + Math.max(row.amount, 0), 0)

  return (
    <Section {...intro} help="예전에 산 물건의 이번 달 할부 회차를 빼고, 이 달에 새로 나간 돈을 봅니다. 일회성과 대출을 모두 넣은 값입니다. 할부에 연결되지 않은 할부 결제는 ‘약정이 아닌 지출’에 남습니다. 연결은 정리의 할부 화면에서 직접 합니다.">
      <Panel className="grid gap-4 p-4 md:p-5">
        <div>
          <p className="tnum text-page font-medium">{formatNetWon(withoutInstallment)}</p>
          <p className="tnum text-caption text-muted-foreground">나간 돈 {formatNetWon(month.total_outflow)}에서 할부 {formatNetWon(month.committed_installment_total)}을 뺐습니다.</p>
        </div>
        {cube.isLoading ? <ListSkeleton rows={4} /> : cube.error ? <ErrorState message={loadErrorMessage(cube.error)} onRetry={() => void cube.refetch()} /> : <>
          <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-full">
            {barTotal > 0 && rows.map((row) => row.amount > 0 && <i key={row.commitment_kind ?? 'ad_hoc'} className="h-full" style={{ width: `${row.amount / barTotal * 100}%`, background: colorOf(row.commitment_kind) }} />)}
          </div>
          <ul aria-label="지급 형태별 구성" className="-mx-2 grid gap-0.5">
            {rows.map((row) => {
              const kind = row.commitment_kind
              const key = kind ?? 'ad_hoc'
              const isOpen = open === key
              const label = kind ? COMMITMENT_KIND_LABELS[kind] ?? kind : '약정이 아닌 지출'
              const target: DrillTarget = kind && KIND_MEASURE[kind]
                ? { kind: 'flow', measure: KIND_MEASURE[kind], month }
                : adHocTarget(month, row.amount)
              return (
                <li key={key}>
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}
                    className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-label hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', isOpen && 'bg-accent-bg hover:bg-accent-bg')}>
                    <i aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: colorOf(kind) }} />
                    <span className="min-w-0 flex-1">{label}{kind === 'installment' ? ' (뺀 금액)' : ''}</span>
                    <span className="tnum shrink-0 text-caption text-muted-foreground">{row.transaction_count}건</span>
                    <span className="tnum shrink-0 font-medium">{formatNetWon(row.amount)}</span>
                  </button>
                  {isOpen ? <div className="py-2"><AmountDrilldown target={target} onClose={() => setOpen(null)} /></div> : null}
                </li>
              )
            })}
          </ul>
        </>}
      </Panel>
    </Section>
  )
}
