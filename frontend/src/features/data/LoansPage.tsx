import { PageBody } from '../../ds/layout'
import { PageHeader } from '../../shell/PageHeader'
import { LoanAccountsSection } from './LoanAccountsSection'
import { LoanLinksSection } from './LoanLinksSection'
import { LoanRulesSection } from './LoanRulesSection'

export function LoansPage() {
  return (
    <>
      <PageHeader title="대출 연결" />
      <PageBody>
        <LoanLinksSection />
        <LoanAccountsSection />
        <LoanRulesSection />
      </PageBody>
    </>
  )
}
