import type { SourceAccount } from '../../types/sourcePolicy'
import { SOURCE_LABEL, sourceReason, sourceTime } from './sourcePresentation'
import { Gap } from '../../ds/layout'

export function InvestmentSourceNotes({ account }: { account: SourceAccount }) {
  const api = account.effective_source === 'toss_securities_api'
  const warnings = account.conflicts.filter((value) =>
    value.startsWith('latest_sync_') || ['instrument_mapping_ambiguous', 'missing_valuation', 'currency_mismatch'].includes(value))
  if (account.fallback_reason) warnings.push(account.fallback_reason)
  return (
    <div className="space-y-1 text-caption text-muted-foreground">
      <p>
        {api ? SOURCE_LABEL.toss_securities_api : [account.broker, account.effective_source ? SOURCE_LABEL.banksalad_snapshot : '선택 자료 없음'].filter(Boolean).join(', ')}
        {account.valuation_at && <><Gap />{account.valuation_precision === 'observation_proxy' ? '조회' : '평가'} {sourceTime(account.valuation_at, api ? 'timestamp' : 'date')}</>}
        {account.is_stale && <span className="text-warn"><Gap />오래된 평가값</span>}
      </p>
      {warnings.map((reason) => <p key={reason} className="text-warn">{sourceReason(reason)}</p>)}
    </div>
  )
}
