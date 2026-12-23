import { PageBody } from '../../ds/layout'
import { PageHeader } from '../../shell/PageHeader'
import { LoanAccountsSection } from './LoanAccountsSection'
import { LoanLinksSection } from './LoanLinksSection'
import { LoanRulesSection } from './LoanRulesSection'

export function LoansPage() {
  return (
    <>
      <PageHeader title="대출 연결" lead="상환 거래를 대출 계좌에 잇고, 계좌 이름과 월 상환액을 고칩니다." />
      <PageBody>
        <LoanLinksSection />
        <LoanAccountsSection />
        <LoanRulesSection />
      </PageBody>
    </>
  )
}
