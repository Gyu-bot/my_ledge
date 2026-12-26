import { InfoTooltip } from '../../components/ui/info-tooltip'
import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { EM_DASH, formatNetWon, formatSignedWon } from '../../ds/format'
import { useNetWorthReconciliation } from '../../hooks/useNetWorth'
import { cn } from '../../lib/utils'
import type { NetWorthMonth, NetWorthMonthsResponse, NetWorthReconciliationResponse, SnapshotIntervalItem, SnapshotIntervalsResponse } from '../../types/netWorth'
import { AmountDrilldown, type DrillTarget } from '../analysis/AmountDrilldown'
import { formatDateKo } from '../analysis/periods'
import { monthEndNotes, monthName } from './monthText'
import { loadErrorMessage, sharePct } from '../analysis/text'
import type { IntervalMeasureKey, IntervalRange, IntervalValues } from './intervalMeasures'
import {
  KIND_TEXT,
  PAIR_STATUS_TEXT,
  STATUS_TEXT,
  reconciliationReasons,
  withheldKindReason,
  withheldUnexplainedReason,
} from './netWorthText'
import { pairKey, transferPurposeLink, type SnapshotPair } from './pairs'
import { Chips, Gap, Panel, Section } from '../../ds/layout'
import { ChangeWaterfall } from './ChangeWaterfall'
import { SnapshotDates } from './SnapshotDates'

/** Keep formatting local to display so evidence strings stay intact in the API. */
function groupWonInText(text: string) {
  return text.replace(/(?<![\d,.])\d{4,}(?=(?:\.\d+)?\s*원)/g, (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ','))
}

interface EquationRowProps {
  sign: '=' | '+' | ''
  label: string
  description: ReactNode
  evidence?: string
  value: number | null
  withheldReason: string
  emphasis?: boolean
  onOpen?: () => void
  open?: boolean
}

function EquationRow({ sign, label, description, evidence, value, withheldReason, emphasis, onOpen, open }: EquationRowProps) {
  return (
    <li className={cn('flex items-start gap-2 px-3.5 py-2.5', emphasis ? 'bg-bg-inset' : undefined)}>
      <span aria-hidden="true" className="tnum w-4 shrink-0 pt-0.5 text-center text-label font-semibold text-muted-foreground">{sign}</span>
      <span className="min-w-0 flex-1">
        <span className={cn('inline-flex items-center gap-1 text-label', emphasis ? 'font-semibold text-foreground' : 'text-foreground')}>
          {sign === '+' ? <span className="sr-only">더하기 </span> : sign === '=' ? <span className="sr-only">같음 </span> : null}
          <span>{label}</span>
          <InfoTooltip label={label} content={description} />
        </span>
        {evidence && <span className="tnum block text-micro text-muted-foreground">{evidence}</span>}
        {value == null ? <span className="mt-0.5 block text-micro font-medium text-warn">보류 이유: {withheldReason}</span> : null}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {value == null ? (
          <Badge variant="warn">계산 보류</Badge>
        ) : (
          <span className={cn('tnum text-label', emphasis ? 'font-bold text-foreground' : 'font-semibold text-foreground')}>{formatSignedWon(value)}</span>
        )}
        {onOpen && value != null ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onOpen}
            className="text-micro font-medium text-accent hover:underline"
            aria-label={`${label} 근거와 거래 열기`}
          >
            근거·거래
          </button>
        ) : null}
      </span>
    </li>
  )
}

const dateText = (date: string | null | undefined) => date ? formatDateKo(date) : '없음'

function KindTable({ data }: { data: NetWorthReconciliationResponse }) {
  const interval = data.interval
  if (!interval) return null
  const other = data.other_kinds
  return (
    <div className="border-y border-ui-border">
      <table className="w-full table-fixed text-caption">
        <caption className="sr-only">스냅샷 종류별 날짜와 값</caption>
        <thead className="bg-bg-inset text-micro text-muted-foreground">
          <tr>
            <th scope="col" className="w-[22%] px-2 py-1.5 text-left font-medium">종류</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">시작 쪽</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">끝 쪽</th>
            <th scope="col" className="w-[30%] px-2 py-1.5 text-left font-medium">짝</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ui-border">
          <tr>
            <th scope="row" className="px-2 py-1.5 text-left font-medium text-foreground">자산(순자산)</th>
            <td className="tnum px-2 py-1.5 break-words">{formatDateKo(interval.start_snapshot_date)}<br /><span className="text-muted-foreground">{data.net_worth_start ? formatNetWon(data.net_worth_start.net_worth) : EM_DASH}</span></td>
            <td className="tnum px-2 py-1.5 break-words">{formatDateKo(interval.end_snapshot_date)}<br /><span className="text-muted-foreground">{data.net_worth_end ? formatNetWon(data.net_worth_end.net_worth) : EM_DASH}</span></td>
            <td className="px-2 py-1.5">구간의 기준</td>
          </tr>
          {data.kinds.map((kind) => (
            <tr key={kind.kind}>
              <th scope="row" className="px-2 py-1.5 text-left font-medium text-foreground">{KIND_TEXT[kind.kind]}</th>
              {(['start', 'end'] as const).map((side) => {
                const value = kind[`${side}_value`]
                const knownTotal = kind[`${side}_known_value_total`]
                const missing = kind[`${side}_value_withheld_reason`] === 'snapshot_value_missing'
                return (
                  <td key={side} className="tnum px-2 py-1.5 break-words">
                    {dateText(kind[`${side}_as_of`])}<br />
                    <span className="text-muted-foreground">
                      {value != null ? formatNetWon(value) : missing ? '값 누락' : EM_DASH}
                      {knownTotal != null ? <><br />확인된 값 합계 {formatNetWon(knownTotal)}</> : null}
                    </span>
                  </td>
                )
              })}
              <td className="px-2 py-1.5">
                {kind.pair_status === 'mismatched' || kind.pair_status === 'incomplete'
                  ? <Badge variant="warn">{PAIR_STATUS_TEXT[kind.pair_status]}</Badge>
                  : PAIR_STATUS_TEXT[kind.pair_status]}
              </td>
            </tr>
          ))}
          {other ? (
            <>
              <tr>
                <th scope="row" className="px-2 py-1.5 text-left font-medium text-foreground">보험</th>
                <td className="tnum px-2 py-1.5">{dateText(other.insurance_start_as_of)}</td>
                <td className="tnum px-2 py-1.5">{dateText(other.insurance_end_as_of)}</td>
                <td className="px-2 py-1.5 text-muted-foreground">대조에 쓰지 않음</td>
              </tr>
              <tr>
                <th scope="row" className="px-2 py-1.5 text-left font-medium text-foreground">프로필</th>
                <td className="tnum px-2 py-1.5">{dateText(other.profile_start_as_of)}</td>
                <td className="tnum px-2 py-1.5">{dateText(other.profile_end_as_of)}</td>
                <td className="px-2 py-1.5 text-muted-foreground">대조에 쓰지 않음</td>
              </tr>
            </>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}

const DESTINATIONS = [
  ['투자·저축', 'var(--ds-chart-1)'],
  ['계좌 간 이동', 'var(--ds-chart-9)'],
  ['대출 원금 상환', 'var(--ds-chart-7)'],
  ['목적 미정', 'var(--ds-chart-4)'],
  ['옮기지 않고 남음', 'var(--ds-chart-other)'],
] as const

/**
 * 상환으로 정한 거래의 반대쪽이 다른 목적에 남아 있을 수 있는 금액의 상한.
 * 거래를 짝짓지 않으므로 겹치는지 단정하지 않고, 한쪽이 남고 반대 방향의 미정·계좌 간 이동이 있을 때만 0보다 크다.
 */
function possibleRepaymentOverlap(transfers: NonNullable<NetWorthReconciliationResponse['transfers']>): { amount: number; hasInternalMove: boolean } {
  const net = transfers.loan_principal_net
  if (net === 0) return { amount: 0, hasInternalMove: false }
  const opposite = net > 0 ? -1 : 1
  const undecided = (transfers.undecided_activity_total + opposite * transfers.undecided_net) / 2
  const internalMove = Math.max(opposite * transfers.internal_move_net, 0)
  return { amount: Math.min(Math.abs(net), undecided + internalMove), hasInternalMove: internalMove > 0 }
}

/** 남은 돈이 이체로 어디에 갔는지. 보낸 쪽이 모두 남은 돈 안에 들어오고 상환이 겹칠 여지가 없을 때만 띠로 그린다. */
function ResidualDestinations({ data, pair }: { data: NetWorthReconciliationResponse; pair: SnapshotPair | null }) {
  const transfers = data.transfers
  const residual = data.items?.residual
  const interval = data.interval
  if (!transfers || residual == null || !interval) return null
  // 대출 원금 상환은 순액 대신 상환액(보낸 쪽과 받은 쪽 중 큰 값)으로 적고, 남음에서 같은 만큼 빼 합계가 남은 돈과 같게 둔다.
  const remaining = residual + transfers.transfer_net - transfers.card_payment_net - transfers.loan_principal_net - transfers.loan_principal_amount
  const amounts = [-transfers.investment_savings_net, -transfers.internal_move_net, transfers.loan_principal_amount, -transfers.undecided_net, remaining]
  const overlap = possibleRepaymentOverlap(transfers)
  const uncertain = overlap.amount > 0
  const rows = DESTINATIONS.map(([label, color], index) => ({ label: uncertain && label === '옮기지 않고 남음' ? `${label} (확정 전)` : label, color, amount: amounts[index] })).filter((row, index) => row.amount !== 0 || (uncertain && index === DESTINATIONS.length - 1))
  const drawable = residual > 0 && !uncertain && rows.every((row) => row.amount > 0)
  const range = { start_date: interval.transaction_start_date, end_date: interval.transaction_end_date }
  return (
    <div className="grid gap-2.5 border-t border-ui-border pt-4">
      <div className="flex items-center gap-1"><h3 className="text-label font-semibold">남은 돈은 어디로 갔나</h3><InfoTooltip label="남은 돈은 어디로 갔나" content="이 기간의 이체를 보낸 쪽을 +로 적었습니다. ‘옮기지 않고 남음’은 남은 돈에서 나머지 이체를 뺀 값입니다. 카드 대금은 카드로 쓴 날 이미 지출로 셌으므로 여기서 빼지 않고 따로 적습니다. 대출 원금 상환은 직접 고른 상환으로 정한 이체를 한 번만 적습니다(양쪽 계좌의 거래가 모두 있어도 한 번). 실제 대출 잔액 감소는 위 대출 항목이 따로 설명합니다. −는 남은 돈보다 더 많이 옮겼거나 다른 계좌에서 받은 돈입니다." /></div>
      {residual <= 0 ? <p className="text-caption text-muted-foreground">이 기간에는 들어온 돈보다 나간 돈이 많거나 같았습니다.</p> : null}
      {drawable ? <div aria-hidden="true" className="flex h-3.5 gap-0.5 overflow-hidden">
        {rows.map((row) => <i key={row.label} className="min-w-1" style={{ flex: `${row.amount} 0 0`, background: row.color }} />)}
      </div> : null}
      <dl className="tnum grid gap-1.5 text-caption">
        {rows.map((row) => <div key={row.label} className="flex items-center justify-between gap-3">
          <dt className="flex items-center gap-2 text-muted-foreground"><i aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: row.color }} />{row.label}</dt>
          <dd>{formatNetWon(row.amount)}</dd>
        </div>)}
      </dl>
      {uncertain ? <p className="text-caption text-muted-foreground">
        대출 원금 상환의 보낸 쪽과 받은 쪽 합계가 다르고, 반대쪽일 수 있는 거래가 목적 미정이나 계좌 간 이동에 있습니다. 같은 상환이라면 ‘옮기지 않고 남음’이 실제보다 최대 {formatNetWon(overlap.amount)} {transfers.loan_principal_net > 0 ? '적습니다' : '많습니다'}. 양쪽 거래를 모두 대출 원금 상환으로 정하면 맞습니다.
      </p> : null}
      {transfers.card_payment_net !== 0 ? <dl className="tnum border-t border-ui-border pt-2 text-caption text-muted-foreground">
        <div className="flex items-center justify-between gap-3"><dt>이미 지출로 센 카드 대금</dt><dd>{formatNetWon(-transfers.card_payment_net)}</dd></div>
      </dl> : null}
      {transfers.undecided_activity_total > 0 || uncertain ? <Button asChild variant="outline" size="sm" className="w-fit">
        <Link to={transferPurposeLink(range, !overlap.hasInternalMove, pair ?? { start_date: interval.start_snapshot_date, end_date: interval.end_snapshot_date })}>이체 목적 정하기</Link>
      </Button> : null}
    </div>
  )
}

function ReconciliationSummary({ data, assetSnapshotCount, pair }: {
  data: NetWorthReconciliationResponse
  assetSnapshotCount: number | null
  pair: SnapshotPair | null
}) {
  const status = STATUS_TEXT[data.status]
  const reasons = reconciliationReasons(data, assetSnapshotCount)
  const items = data.items
  const mismatch = data.status === 'snapshot_dates_mismatched' || data.kinds.some((kind) => kind.pair_status === 'mismatched')
  const summary = (
    <div className="grid content-start gap-4">
      <div className="grid gap-2">
        <div role="group" aria-label="대조 상태" className="flex flex-wrap items-center gap-1.5">
          {data.status === 'complete' ? <span className="text-caption text-muted-foreground">{status.label}</span> : <Badge variant={status.variant}>! {status.label}</Badge>}
          {mismatch && data.status !== 'snapshot_dates_mismatched' && <Badge variant="warn">기준일 불일치</Badge>}
          <InfoTooltip label={status.label} content={status.description} />
        </div>
        {items && (
          <div role="group" aria-label="순자산 대조 요약" className="grid gap-1.5">
            <p><span className="sr-only">순자산 변동 </span><span className="tnum text-kpi font-medium">{formatSignedWon(items.net_worth_change)}</span></p>
            <p className="tnum text-caption text-muted-foreground">설명되지 않는 차이{' '}
              {items.unexplained_difference == null ? <Badge variant="warn">계산 보류</Badge> : <strong className="font-semibold text-foreground">{formatSignedWon(items.unexplained_difference)}</strong>}
              {items.unexplained_share_of_change != null ? `, 순자산 변동의 ${sharePct(Math.abs(items.unexplained_share_of_change))}` : null}
            </p>
            {items.investment_valuation_change_provisional && (
              <p className="flex items-center gap-0.5 text-caption text-warn">투자 평가 변동은 잠정값입니다<InfoTooltip label="투자 평가 변동 잠정" content={items.investment_valuation_change_provisional_reason ? groupWonInText(items.investment_valuation_change_provisional_reason) : undefined} /></p>
            )}
          </div>
        )}
        {reasons.length > 0 ? (
          <ul aria-label="상태의 이유" className="grid gap-1 text-caption text-muted-foreground">
            {reasons.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        ) : null}
      </div>
      <ResidualDestinations data={data} pair={pair} />
    </div>
  )
  if (!items) return <Panel className="p-4 md:p-5">{summary}</Panel>
  return (
    <div className="grid gap-3.5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] [&>*]:min-w-0">
      <Panel className="grid content-center gap-3 p-4 md:p-5"><ChangeWaterfall items={items} /></Panel>
      <Panel className="p-4 md:p-5">{summary}</Panel>
    </div>
  )
}

function ReconciliationBody({ data }: { data: NetWorthReconciliationResponse }) {
  const [drill, setDrill] = useState<IntervalMeasureKey | null>(null)
  if (!data.interval || !data.items) return null

  const interval = data.interval
  const items = data.items
  const flow = data.flow
  const transfers = data.transfers
  const range: IntervalRange = {
    start_snapshot_date: interval.start_snapshot_date,
    end_snapshot_date: interval.end_snapshot_date,
    start_date: interval.transaction_start_date,
    end_date: interval.transaction_end_date,
  }
  const values: IntervalValues | null = flow && transfers
    ? {
        income_total: flow.income_total,
        total_outflow: flow.total_outflow,
        residual: flow.residual,
        transaction_count: flow.transaction_count,
        investment_savings_net: transfers.investment_savings_net,
        internal_move_net: transfers.internal_move_net,
        card_payment_net: transfers.card_payment_net,
        loan_principal_net: transfers.loan_principal_net,
        loan_principal_amount: transfers.loan_principal_amount,
        undecided_net: transfers.undecided_net,
      }
    : null
  const loans = data.kinds.find((kind) => kind.kind === 'loans')
  const investments = data.kinds.find((kind) => kind.kind === 'investments')
  const parts = [items.residual, items.loan_balance_decrease, items.investment_valuation_change, items.unexplained_difference]
  const allPresent = parts.every((part): part is number => part != null)
  const addsUp = allPresent && parts.reduce<number>((sum, part) => sum + (part ?? 0), 0) === items.net_worth_change

  function toggle(measure: IntervalMeasureKey) {
    setDrill((current) => (current === measure ? null : measure))
  }
  const drillPanel = (measures: IntervalMeasureKey[]) =>
    drill && values && measures.includes(drill) ? (
      <AmountDrilldown
        target={{ kind: 'interval', measure: drill, range, values }}
        onClose={() => setDrill(null)}
        onNavigate={(next: DrillTarget) => {
          if (next.kind === 'interval') setDrill(next.measure)
        }}
        nonKrwCount={data.transactions?.non_krw_transaction_count ?? 0}
      />
    ) : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-2 text-caption">
        <div className="flex items-center gap-1">
          <h3 className="font-semibold">구간의 거래</h3>
          <InfoTooltip label="구간의 거래" content={`스냅샷은 그날 끝의 잔액으로 봅니다. 시작 스냅샷일(${formatDateKo(interval.start_snapshot_date)})의 거래는 시작 잔액에 이미 들어 있어 빼고, 다음 날부터 끝 스냅샷일(${formatDateKo(interval.end_snapshot_date)})까지 셉니다. 이어지는 구간이 같은 날을 두 번 세지 않습니다.`} />
        </div>
        <span className="tnum text-muted-foreground">{formatDateKo(interval.transaction_start_date)} ~ {formatDateKo(interval.transaction_end_date)}</span>
        {flow ? <span className="tnum text-muted-foreground">{flow.transaction_count}건</span> : null}
      </div>

      <section aria-label="순자산 변동 대조식">
        <div className="mb-1.5 flex items-center gap-1"><h3 className="text-label font-semibold text-foreground">순자산 변동 = 남은 돈 + 대출 잔액 감소 + 투자 평가 변동 + 설명되지 않는 차이</h3><InfoTooltip label="순자산 변동 대조식" content={addsUp ? "네 항목을 더하면 순자산 변동과 같습니다." : undefined} /></div>
        <ul className="divide-y divide-ui-border border-y border-ui-border">
          <EquationRow
            sign=""
            emphasis
            label="순자산 변동"
            description="자산 스냅샷 두 날짜의 순자산 차이"
            evidence={data.net_worth_start && data.net_worth_end
              ? `끝 ${formatNetWon(data.net_worth_end.net_worth)} − 시작 ${formatNetWon(data.net_worth_start.net_worth)}` : undefined}
            value={items.net_worth_change}
            withheldReason=""
          />
          <EquationRow
            sign="="
            label="남은 돈 (들어온 돈 − 나간 돈)"
            description="구간 거래의 들어온 돈에서 나간 돈을 뺍니다. 대출 원리금은 나간 돈에 들어 있습니다."
            evidence={flow ? `들어온 돈 ${formatNetWon(flow.income_total)} − 나간 돈 ${formatNetWon(flow.total_outflow)} (원리금 ${formatNetWon(flow.committed_loan_total)} 포함)` : undefined}
            value={items.residual}
            withheldReason="구간의 거래 기록이 없어 계산하지 않았습니다."
            onOpen={values ? () => toggle('residual') : undefined}
            open={drill === 'residual' || drill === 'income_total' || drill === 'total_outflow'}
          />
          <EquationRow
            sign="+"
            label="대출 잔액 감소"
            description="대출 스냅샷의 시작 잔액에서 끝 잔액을 뺍니다. 원리금 중 원금만큼 순자산으로 돌아오는 몫이며, 원금·이자를 추정으로 나누지 않습니다."
            evidence={loans && loans.start_value != null && loans.end_value != null
              ? `잔액 ${formatNetWon(loans.start_value)} → ${formatNetWon(loans.end_value)}` : undefined}
            value={items.loan_balance_decrease}
            withheldReason={withheldKindReason(loans)}
          />
          <EquationRow
            sign="+"
            label={items.investment_valuation_change_provisional ? '투자 평가 변동, 잠정' : '투자 평가 변동'}
            description="투자 스냅샷 평가액 변화에서 투자 이체로 들어간 돈을 뺍니다. 시세를 따로 조회하지 않고 스냅샷 값만 씁니다."
            evidence={items.investment_value_change != null
              ? `평가액 변화 ${formatSignedWon(items.investment_value_change)} − 투자 이체 ${formatSignedWon(items.investment_net_transfer_in)}` : undefined}
            value={items.investment_valuation_change}
            withheldReason={withheldKindReason(investments)}
          />
          <EquationRow
            sign="+"
            label="설명되지 않는 차이"
            description="기록으로 설명되지 않는 나머지입니다. 추정 항목으로 채우지 않고 그대로 둡니다. 기록되지 않은 수수료, 장부에 없는 계좌로 보낸 돈, 이체로 들어온 대출금, 예금 이자, 스냅샷을 찍은 시각 뒤의 같은 날 거래 같은 것이 여기에 남습니다."
            value={items.unexplained_difference}
            withheldReason={withheldUnexplainedReason(data.status)}
          />
        </ul>
        <p className="mt-2 text-caption text-muted-foreground">
          설명되지 않는 차이의 비중 (순자산 변동 절댓값 대비): {sharePct(items.unexplained_share_of_change)}
          {items.unexplained_share_withheld_reason === 'net_worth_change_zero' ? ', 순자산 변동이 0원이어서 비중을 내지 않습니다.' : null}
          {items.unexplained_share_withheld_reason === 'unexplained_not_computable' ? ', 설명되지 않는 차이를 계산할 수 없어 비중을 내지 않습니다.' : null}
        </p>
        {allPresent && !addsUp ? (
          <p role="status" className="mt-1.5 text-caption text-warn">네 항목의 합이 순자산 변동과 다릅니다. 응답 값을 그대로 보이고 있으니 알려 주세요.</p>
        ) : null}
        <div className="mt-2">{drillPanel(['residual', 'income_total', 'total_outflow'])}</div>
      </section>

      {transfers ? (
        <section aria-label="남은 돈의 행방">
<div className="mb-1.5 flex items-center gap-1"><h3 className="text-label font-semibold text-foreground">남은 돈의 행방 (이체)</h3><InfoTooltip label="남은 돈의 행방 (이체)" content={"이체는 수입·지출에 넣지 않고 따로 봅니다. 받은 돈은 +, 보낸 돈은 − 그대로 더합니다. 내 장부 안의 두 계좌 사이 이동은 양쪽 거래를 모두 ‘계좌 간 이동’으로 정하면 서로 지워져 두 번 세지 않습니다."} /></div>
          <ul className="divide-y divide-ui-border border-y border-ui-border">
            {([
              ['transfer_investment_savings', '투자·저축 이체', transfers.investment_savings_net, `투자 ${formatSignedWon(transfers.investment_net)}, 저축 ${formatSignedWon(transfers.savings_net)}`, undefined],
              ['transfer_internal_move', '계좌 간 이동', transfers.internal_move_net, '내 계좌 사이에서 오간 돈', undefined],
              ['transfer_loan_principal', '대출 원금 상환 (이체 순액)', transfers.loan_principal_net, '직접 골라서 갚은 원금으로 정한 이체. 양쪽 계좌의 거래가 모두 있으면 순액은 0이지만 상환액은 한 번 셉니다. 실제 대출 잔액 감소는 대출 스냅샷 항목이 따로 설명하며, 이 값을 대조에 더하지 않습니다.', transfers.loan_principal_amount || transfers.loan_principal_net ? `상환액 ${formatNetWon(transfers.loan_principal_amount)}: 보낸 쪽 ${formatNetWon(transfers.loan_principal_sent_total)}, 받은 쪽 ${formatNetWon(transfers.loan_principal_received_total)} 중 큰 값` : undefined],
              ['transfer_card_payment', '카드결제대금', transfers.card_payment_net, '이미 지출로 센 카드 대금', undefined],
              ['transfer_undecided', '목적 미정 이체', transfers.undecided_net, '아직 목적을 정하지 않은 이체', undefined],
            ] as const).map(([measure, label, value, description, evidence]) => (
              <EquationRow
                key={measure}
                sign=""
                label={label}
                description={description}
                evidence={evidence}
                value={value}
                withheldReason=""
                onOpen={values ? () => toggle(measure) : undefined}
                open={drill === measure}
              />
            ))}
            <EquationRow sign="=" emphasis label="이체 합계" description="다섯 줄의 합" value={transfers.transfer_net} withheldReason="" />
          </ul>
          <div className="mt-2">{drillPanel(['transfer_investment_savings', 'transfer_internal_move', 'transfer_loan_principal', 'transfer_card_payment', 'transfer_undecided'])}</div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption">
            <span className="text-muted-foreground">
              목적이 정해지지 않은 이체: 이체 금액의{' '}
              <strong className="tnum font-semibold text-foreground">{sharePct(transfers.undecided_share)}</strong>
              {transfers.activity_total > 0 ? (
                <span className="tnum text-muted-foreground"> ({formatNetWon(transfers.undecided_activity_total)} / {formatNetWon(transfers.activity_total)}, 오간 금액 기준)</span>
              ) : <span className="text-muted-foreground"> (이 구간에 이체 없음)</span>}
            </span>
          </div>
        </section>
      ) : null}

      <section aria-label="스냅샷 종류별 짝">
        <div className="mb-1.5 flex items-center gap-1"><h3 className="text-label font-semibold text-foreground">스냅샷 종류별 짝</h3><InfoTooltip label="스냅샷 종류별 짝" content="날짜는 종류마다 그 날 또는 그 전의 가장 가까운 스냅샷입니다. 종류마다 날짜를 따로 두며 하나로 합치지 않습니다." /></div>
        <KindTable data={data} />
      </section>
    </div>
  )
}

/** 처음에는 최근 열두 달만. 그 앞의 달은 눌러서 펼친다. */
const CHIP_LIMIT = 12

function IntervalList({
  intervals,
  selectedKey,
  onSelect,
}: {
  intervals: SnapshotIntervalItem[]
  selectedKey: string | null
  onSelect: (pair: SnapshotPair) => void
}) {
  return (
    <ul aria-label="스냅샷 구간 목록" className="divide-y divide-ui-border border-y border-ui-border">
      {intervals.map((item) => {
        const key = pairKey({ start_date: item.start_snapshot_date, end_date: item.end_snapshot_date })
        const selected = key === selectedKey
        return (
          <li key={key}>
            <button
              type="button"
              aria-current={selected ? 'true' : undefined}
              onClick={() => onSelect({ start_date: item.start_snapshot_date, end_date: item.end_snapshot_date })}
              className={cn(
                'flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-left text-caption transition-colors duration-fast',
                selected ? 'bg-bg-selected' : 'hover:bg-bg-inset',
              )}
            >
              <span className="tnum min-w-0 flex-1 basis-44 font-medium text-foreground">
                {selected ? <span className="sr-only">보고 있는 구간: </span> : null}
                {formatDateKo(item.start_snapshot_date)}부터 {formatDateKo(item.end_snapshot_date)}까지
              </span>
              {item.status === 'complete' ? null : <Badge variant={STATUS_TEXT[item.status].variant}>{STATUS_TEXT[item.status].label}</Badge>}
              <span className="tnum text-muted-foreground">순자산 변동 {formatSignedWon(item.net_worth_change)}</span>
              <span className="tnum text-muted-foreground">
                설명되지 않는 차이 {item.unexplained_difference != null ? formatSignedWon(item.unexplained_difference) : '계산 보류'}
              </span>
              <span className="tnum text-muted-foreground">이체 미정 {sharePct(item.transfer_undecided_share)}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

interface ReconciliationSectionProps {
  intervals: SnapshotIntervalsResponse | undefined
  intervalsLoading: boolean
  intervalsError: unknown
  onRetryIntervals: () => void
  /** 고른 달이나 스냅샷 구간의 두 날짜. null이면 최근 두 자산 스냅샷 */
  pair: SnapshotPair | null
  onSelect: (pair: SnapshotPair | null) => void
  months: { data?: NetWorthMonthsResponse; isLoading: boolean; error: unknown; refetch: () => unknown }
  /** 보고 있는 달. null이면 달이 아니라 스냅샷 구간을 보고 있다 */
  month: NetWorthMonth | null
  /** 주소에 적힌 달을 고를 수 없어 다른 달을 보이고 있다 */
  staleMonth: boolean
  onSelectMonth: (period: string) => void
}

/** 순자산 대조 (Implentation-plan.md 2.5) — 값은 응답 그대로, 보류된 값은 보류로 보인다. */
export function ReconciliationSection({ intervals, intervalsLoading, intervalsError, onRetryIntervals, pair, onSelect, months, month, staleMonth, onSelectMonth }: ReconciliationSectionProps) {
  const [open, setOpen] = useState(false)
  const [allMonths, setAllMonths] = useState(false)
  const detailsId = useId()
  // 어느 달인지 정해지기 전에는 최근 구간을 잠깐 보였다가 바꾸지 않는다.
  const waiting = pair == null && months.isLoading
  const reconciliation = useNetWorthReconciliation(pair, !waiting)
  const list = intervals?.intervals ?? []
  const data = reconciliation.data
  const currentKey = data?.interval
    ? pairKey({ start_date: data.interval.start_snapshot_date, end_date: data.interval.end_snapshot_date })
    : pair
      ? pairKey(pair)
      : null
  const badRequest = reconciliation.error instanceof Error && reconciliation.error.message.startsWith('422')

  const monthList = months.data?.months ?? []
  const latestYear = monthList[0]?.period.slice(0, 4)
  const shownMonths = allMonths || (month != null && monthList.indexOf(month) >= CHIP_LIMIT) ? monthList : monthList.slice(0, CHIP_LIMIT)
  const monthOptions = [...shownMonths].reverse().map((item) => ({
    value: item.period,
    label: monthName(item, latestYear),
    ariaLabel: `${monthName(item)}, ${formatDateKo(item.start_snapshot_date)}부터 ${formatDateKo(item.end_snapshot_date)}까지`,
  }))
  const notes = month && months.data ? monthEndNotes(month, months.data.far_from_month_end_days) : []

  return (
    <Section title="왜 달라졌나"
      description={data?.interval ? <span className="tnum"><strong className="font-semibold text-foreground">{month ? monthName(month) : '스냅샷 구간'}</strong><Gap />{formatDateKo(data.interval.start_snapshot_date)}부터 {formatDateKo(data.interval.end_snapshot_date)}까지</span> : '두 자산 스냅샷 사이의 변화'}
      help={<div className="space-y-1.5">
        <p>두 자산 스냅샷 사이의 변동을 같은 구간의 거래와 대출·투자 스냅샷으로 설명합니다.</p>
        <p>한 달은 앞선 달의 마지막 스냅샷부터 그 달의 마지막 스냅샷까지입니다. 스냅샷이 없는 달은 다음 달과 묶고, 끝나지 않은 달은 고르지 않습니다.</p>
        {data?.status_note && <p>{groupWonInText(data.status_note).replace(/status=complete/g, '대조 항목 계산 완료').replace(/unexplained_difference/g, '설명되지 않는 차이').replace(/unexplained_share_of_change/g, '설명되지 않는 차이의 비중')}</p>}
      </div>}>
      {monthOptions.length > 0 ? <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {shownMonths.length < monthList.length ? <Button variant="outline" size="sm" onClick={() => setAllMonths(true)}>이전 달 {monthList.length - shownMonths.length}개 더 보기</Button> : null}
          <Chips label="달 고르기" options={monthOptions} value={month?.period ?? ''} onChange={onSelectMonth} />
        </div>
        {staleMonth ? <p role="status" className="text-caption text-warn">주소에 적힌 달은 고를 수 없어 가장 최근 달을 보입니다.</p> : null}
        {!month ? <p className="text-caption text-muted-foreground">순자산 기록에서 고른 스냅샷 구간입니다. 달을 누르면 달 단위로 돌아갑니다.</p> : null}
        {notes.map((note) => <p key={note} className="tnum text-caption text-warn">! {note}</p>)}
      </div> : months.error ? <ErrorState message={`고를 수 있는 달을 불러오지 못했습니다. ${loadErrorMessage(months.error)}`} onRetry={() => void months.refetch()} />
        : months.data && pair == null ? <p className="text-caption text-muted-foreground">마감된 달 가운데 견줄 스냅샷이 두 달 이상 없어, 최근 스냅샷 구간을 보입니다.</p> : null}
      {waiting || reconciliation.isLoading ? (
        <Panel className="p-4 md:p-5"><ListSkeleton rows={5} /></Panel>
      ) : badRequest ? (
        <Panel className="p-4 md:p-5"><EmptyState message="주소에 적힌 날짜가 자산 스냅샷 날짜가 아니거나 순서가 바뀌었습니다.">
          <button type="button" onClick={() => onSelect(null)} className="text-caption font-medium text-accent hover:underline">최근 달 보기</button>
        </EmptyState></Panel>
      ) : reconciliation.error || !data ? (
        <Panel className="p-4 md:p-5"><ErrorState message={loadErrorMessage(reconciliation.error)} onRetry={() => void reconciliation.refetch()} /></Panel>
      ) : (
        <ReconciliationSummary data={data} pair={pair} assetSnapshotCount={intervals ? intervals.snapshot_dates.assets.length : null} />
      )}
      {intervalsError ? <ErrorState message={loadErrorMessage(intervalsError)} onRetry={onRetryIntervals} />
        : null}
      <Button variant="outline" size="sm" className="w-fit" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}>
        {open ? '대조 상세 접기' : '대조 상세 보기'} <ChevronDown aria-hidden="true" className={cn('size-4', open && 'rotate-180')} />
      </Button>
      <div id={detailsId} hidden={!open}>
        {open && <Panel className="grid gap-6 p-4 md:p-5 [&>*]:min-w-0">
          {data?.interval && data.items && !reconciliation.error ? <ReconciliationBody key={currentKey} data={data} /> : null}
          <section aria-label="스냅샷 구간" className="space-y-2">
            <div className="flex items-center gap-1"><h3 className="text-label font-semibold">스냅샷 구간</h3><InfoTooltip label="스냅샷 구간" content="이어지는 두 자산 스냅샷마다 한 구간입니다. 누르면 위의 대조가 바뀝니다." /></div>
            {intervalsLoading ? <ListSkeleton rows={3} />
              : list.length === 0 && !intervalsError ? <EmptyState message="자산 스냅샷이 두 날짜 이상 있어야 구간이 생깁니다." actionLabel="가져오기" actionTo="/records/import" />
              : <IntervalList intervals={list} selectedKey={currentKey} onSelect={onSelect} />}
          </section>
          {intervals ? <section aria-label="종류별 스냅샷 날짜" className="space-y-2">
            <div className="flex items-center gap-1"><h3 className="text-label font-semibold">종류별 스냅샷 날짜</h3><InfoTooltip label="종류별 스냅샷 날짜" content="내보내기 파일마다 잔액을 찍은 날짜입니다. 종류마다 날짜가 다를 수 있어 따로 적습니다." /></div>
            <SnapshotDates data={intervals} />
          </section> : null}
        </Panel>}
      </div>
    </Section>
  )
}
