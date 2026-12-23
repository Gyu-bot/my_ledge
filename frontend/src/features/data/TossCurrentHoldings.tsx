import type { SelectedInvestments, SourceAccount } from '../../types/sourcePolicy'
import { InvestmentSourceNotes } from '../assets/InvestmentSourceNotes'
import { sourceMoney } from '../assets/sourcePresentation'
import { Gap } from '../../ds/layout'

export function TossCurrentHoldings({ account, data }: { account: SourceAccount; data: SelectedInvestments }) {
  const holdings = data.items.filter((item) => item.account_key === account.account_key && item.source === 'toss_securities_api')
  const partial = account.conflicts.some((reason) => ['missing_valuation', 'currency_mismatch', 'instrument_mapping_ambiguous'].includes(reason))
  return (
    <div className="space-y-2 py-3">
      <InvestmentSourceNotes account={account} />
      <details>
        <summary className="cursor-pointer text-label font-medium">
          현재 보유 {holdings.length}종목<Gap />{partial && '확인된 소계 '}{sourceMoney(account.market_value)}
        </summary>
        <ul className="mt-1 divide-y divide-border-subtle">
          {holdings.map((item, i) => (
            <li className="flex flex-wrap justify-between gap-2 py-2 text-caption" key={item.instrument_key + ':' + i}>
              <span className="break-all">{item.product_name}</span>
              <span className="tnum">{item.market_value == null ? '평가액 없음' : item.currency === 'KRW' ? sourceMoney(item.market_value) : item.market_value + ' ' + item.currency}</span>
            </li>
          ))}
        </ul>
      </details>
      {data.estimated_net_worth == null && <p className="text-caption text-warn">교체 범위나 평가액을 확인할 수 없어 현재 순자산 추정을 보류했습니다.</p>}
    </div>
  )
}
