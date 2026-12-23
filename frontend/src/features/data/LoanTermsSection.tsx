import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { formatWon } from '../../ds/format'
import { ItemTitle, Panel, Section } from '../../ds/layout'
import { RowsSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { useLoanSummary } from '../../hooks/useAssets'
import { loadErrorMessage } from '../analysis/text'
import { loanIcon } from '../commitments/commitmentText'
import { loanRepaymentLabel, monthlyPaymentSourceLabel } from '../networth/loanPresentation'

/** 대출 상환 정보는 대출 연결 화면 한 곳에서만 고친다. 여기서는 지금 값을 보이고 그리로 보낸다. */
export function LoanTermsSection() {
  const loans = useLoanSummary()
  if (!loans.isLoading && !loans.error && !loans.data?.items.length) return null
  return (
    <Section level={3} title="대출" help="월 상환액과 방식은 자산·부채와 약정에 함께 쓰입니다.">
      {loans.isLoading ? <RowsSkeleton rows={4} height={62} /> : loans.error ? <ErrorState message={loadErrorMessage(loans.error)} onRetry={() => void loans.refetch()} /> : (
        <Panel><ul aria-label="대출 상환 정보">
          {loans.data?.items.map((loan, index) => {
            const name = loan.product_name
            return (
              <li key={loan.id ?? index} className="flex items-center gap-4 border-t border-ui-border px-4 py-3 first:border-t-0 hover:bg-bg-hover md:px-[18px]">
                <ItemTitle className="flex-1" icon={loanIcon(name, loan.loan_kind)} title={name} sub={`${loan.lender}, ${loanRepaymentLabel(loan)}`} />
                <div className="text-right">
                  <p className="tnum text-label font-semibold">{loan.monthly_payment != null ? formatWon(Number(loan.monthly_payment)) : loan.loan_kind === 'overdraft' ? '상환 회차 없음' : '월 상환액 없음'}</p>
                  {loan.monthly_payment != null ? <p className="text-caption text-muted-foreground">{monthlyPaymentSourceLabel(loan)}</p> : null}
                </div>
                <Button size="sm" variant="outline" asChild><Link to="/cleanup/loans" aria-label={`${name} 대출 연결에서 고치기`}>고치기</Link></Button>
              </li>
            )
          })}
        </ul></Panel>
      )}
    </Section>
  )
}
