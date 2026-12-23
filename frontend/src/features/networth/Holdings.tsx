import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Shield } from 'lucide-react'
import { Gap, ItemTitle, Panel, Section } from '../../ds/layout'
import { EM_DASH, formatNetWon, formatPct, formatWonCompact } from '../../ds/format'
import { Provenance } from '../../ds/Provenance'
import { SegmentedControl } from '../../ds/SegmentedControl'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useInsuranceSummary, useLoanSummary } from '../../hooks/useAssets'
import { useAnalyticsSettings } from '../../hooks/useSettings'
import type { LoanItem } from '../../types/asset'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage } from '../analysis/text'
import { loanIcon } from '../commitments/commitmentText'
import { CurrentInvestments } from './CurrentInvestments'
import { loanRepaymentLabel, monthlyPaymentEvidence, monthlyPaymentMissingLabel, monthlyPaymentSourceLabel } from './loanPresentation'
import { decimal } from './netWorthSeries'

const TABS = [{ value: 'loans', label: '대출' }, { value: 'investments', label: '투자' }, { value: 'insurance', label: '보험' }] as const
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-ui-border px-4 py-3 first:border-t-0 md:px-[18px]'
const link = 'text-caption font-medium text-accent hover:underline'

function LoanRow({ loan }: { loan: LoanItem }) {
  const principal = decimal(loan.principal)
  const balance = decimal(loan.balance)
  const rate = decimal(loan.interest_rate)
  const payment = decimal(loan.monthly_payment)
  const repaid = loan.loan_kind !== 'overdraft' && principal && principal > 0 && balance != null ? 1 - balance / principal : null
  return (
    <li className={ROW}>
      <ItemTitle icon={loanIcon(loan.product_name, loan.loan_kind)} title={loan.product_name} sub={[
        loan.lender,
        loanRepaymentLabel(loan),
        rate != null ? `연 ${rate.toFixed(2)}%` : null,
        loan.maturity_date ? `${formatDateKo(loan.maturity_date)} 만기` : '만기 기록 없음',
      ].filter(Boolean).join(', ')} />
      <div className="tnum text-right">
        <p className="text-label font-semibold">{balance != null ? formatNetWon(balance) : '잔액 기록 없음'}</p>
        <p className="flex items-center justify-end gap-1 text-caption text-muted-foreground">
          {payment != null ? `월 ${formatNetWon(payment)}` : '월 상환액 기록 없음'}
          <Provenance title="월상환액 출처" rows={[{ label: '출처', value: monthlyPaymentSourceLabel(loan) }]} note={[monthlyPaymentMissingLabel(loan), ...monthlyPaymentEvidence(loan)].filter(Boolean).join(', ')} />
        </p>
        {repaid != null && repaid >= 0 ? <p className="text-caption text-muted-foreground">원금의 {formatPct(repaid * 100, 0)} 갚음</p> : null}
      </div>
    </li>
  )
}

function Loans() {
  const loans = useLoanSummary()
  const settings = useAnalyticsSettings()
  const strategy = settings.data?.effective.financial_targets.debt_strategy_preference ?? null
  const items = useMemo(() => {
    const value = (raw: string | null) => decimal(raw) ?? 0
    return [...(loans.data?.items ?? [])].sort((a, b) => strategy === 'avalanche' ? value(b.interest_rate) - value(a.interest_rate)
      : strategy === 'snowball' ? value(a.balance) - value(b.balance) : value(b.balance) - value(a.balance))
  }, [loans.data?.items, strategy])
  if (loans.isLoading) return <Panel className="p-4 md:p-5"><ListSkeleton rows={4} /></Panel>
  if (loans.error) return <Panel className="p-4 md:p-5"><ErrorState message={loadErrorMessage(loans.error)} onRetry={() => void loans.refetch()} /></Panel>
  if (!items.length || !loans.data) return <Panel className="p-4 md:p-5"><EmptyState message="대출 데이터가 없습니다" /></Panel>
  const { principal, balance } = loans.data.totals
  return <div className="grid gap-3">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-caption text-muted-foreground">
      <p className="tnum">처음 빌린 돈 {formatWonCompact(decimal(principal) ?? 0)}<Gap />남은 잔액 {formatWonCompact(decimal(balance) ?? 0)}<Gap />정렬 {strategy === 'avalanche' ? '고금리순' : strategy === 'snowball' ? '잔액 적은 순' : '잔액순'}</p>
      <p className="flex gap-4"><Link to="/commitments" className={link}>달마다 갚은 기록은 약정에서</Link><Link to="/cleanup/loans" className={link}>대출 정리</Link></p>
    </div>
    <Panel><ul aria-label="대출 목록">{items.map((loan, index) => <LoanRow key={loan.id ?? index} loan={loan} />)}</ul></Panel>
  </div>
}

function Insurance() {
  const insurance = useInsuranceSummary()
  const data = insurance.data
  if (insurance.isLoading) return <Panel className="p-4 md:p-5"><ListSkeleton rows={3} /></Panel>
  if (insurance.error) return <Panel className="p-4 md:p-5"><ErrorState message={loadErrorMessage(insurance.error)} onRetry={() => void insurance.refetch()} /></Panel>
  if (!data?.items.length) return <Panel className="p-4 md:p-5"><EmptyState message="보험 계약 스냅샷이 없습니다" /></Panel>
  const premium = data.monthly_premium_estimate
  return <div className="grid gap-3">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
      {data.snapshot_date ? <p>{formatDateKo(data.snapshot_date)} 스냅샷</p> : null}
      <p className="flex items-center gap-1">월 보험료 추정 <span className="tnum font-semibold text-estimate">{premium.amount != null ? formatNetWon(decimal(premium.amount) ?? 0) : EM_DASH}</span>
        <Provenance title="월 보험료 추정" rows={premium.period ? [{ label: '기준 월', value: premium.period }] : []} note="최근 마감월의 보험 카테고리 순지출입니다. 사용자가 변경한 카테고리를 우선하며, 환급·취소는 차감합니다." />
      </p>
    </div>
    <Panel><ul aria-label="보험 목록">
      {data.items.map((contract) => <li key={contract.id} className={ROW}>
        <ItemTitle icon={Shield} title={contract.product_name} sub={[contract.insurer, contract.contract_status, contract.maturity_date ? `${formatDateKo(contract.maturity_date)} 만기` : null].filter(Boolean).join(', ')} />
        <div className="tnum text-right"><p className="text-label font-semibold">{contract.total_paid != null ? formatNetWon(decimal(contract.total_paid) ?? 0) : '납입 기록 없음'}</p>{contract.total_paid != null ? <p className="text-caption text-muted-foreground">지금까지 납입</p> : null}</div>
      </li>)}
    </ul></Panel>
  </div>
}

/** 대출·투자·보험 목록. 고른 목록은 주소(`tab`)에 남는다. */
export function Holdings() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab = raw === 'investments' || raw === 'insurance' ? raw : 'loans'
  return (
    <Section title="가진 것과 갚을 것" action={<SegmentedControl ariaLabel="대출·투자·보험" options={TABS} value={tab} onChange={(value) => setParams((current) => {
      const next = new URLSearchParams(current)
      if (value === 'loans') next.delete('tab')
      else next.set('tab', value)
      return next
    }, { replace: true })} />}>
      {tab === 'loans' ? <Loans /> : tab === 'investments' ? <CurrentInvestments /> : <Insurance />}
    </Section>
  )
}
