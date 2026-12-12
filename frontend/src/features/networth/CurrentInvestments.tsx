import { HBarList } from '../../ds/charts/HBarList'
import { formatPct } from '../../ds/format'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useSelectedInvestments } from '../../hooks/useSourcePolicy'
import { InvestmentSourceNotes } from '../assets/InvestmentSourceNotes'
import { sourceMoney } from '../assets/sourcePresentation'
import { NetWorthCard } from './NetWorthCard'

export function CurrentInvestments() {
  const query = useSelectedInvestments()
  const data = query.data
  const total = data?.investment_total_complete ? Number(data.investment_total) : 0
  const priced = (data?.items ?? []).filter((item) => item.market_value != null && item.currency === 'KRW')
  const max = Math.max(1, ...priced.map((item) => Math.abs(Number(item.market_value))))
  const usesApi = data?.accounts.some((account) => account.effective_source === 'toss_securities_api')
  return (
    <NetWorthCard title="현재 투자 내역" meta="계좌별로 선택된 한 곳의 평가액만 반영합니다. 과거 순자산 추이와 결산은 뱅크샐러드 기록을 유지합니다.">
      {query.isLoading ? <ListSkeleton rows={4} /> : query.error || !data ?
        <ErrorState message="현재 투자 내역을 불러오지 못했습니다." onRetry={() => void query.refetch()} /> :
        <div className="space-y-3">
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-label font-medium">
            <p>{data.investment_total_complete ? '투자 평가액' : '확인된 평가액 소계'} <span className="tnum">{sourceMoney(data.investment_total)}</span></p>
            {usesApi && <p className="text-estimate">현재 추정 순자산 <span className="tnum">{sourceMoney(data.estimated_net_worth)}</span></p>}
          </div>
          {usesApi && data.estimated_net_worth == null && <p className="text-caption text-warn">교체할 자산 범위나 평가액을 확정할 수 없어 순자산 추정을 보류했습니다.</p>}
          {data.mixed_dates && <p className="text-caption text-warn">평가일이 다릅니다. 시점 사이의 이체로 중복이나 누락이 생길 수 있습니다.</p>}
          {data.accounts.map((account) => {
            const rows = data.items.filter((item) => item.account_key === account.account_key)
            return (
              <div key={account.account_key} className="space-y-2 border-t border-ui-border pt-3">
                <InvestmentSourceNotes account={account} />
                <HBarList maxAmount={max} items={priced.filter((item) => item.account_key === account.account_key).map((item) => ({
                  label: item.product_name,
                  amount: Number(item.market_value),
                  sub: <>
                    {total > 0 && formatPct(Number(item.market_value) / total * 100, 0)}
                    {item.return_rate != null && <span className={Number(item.return_rate) >= 0 ? 'text-income' : 'text-expense'}>
                      {' '}{Number(item.return_rate) >= 0 ? '+' : ''}{Number(item.return_rate).toFixed(1)}%
                    </span>}
                  </>,
                }))} />
                {rows.filter((item) => item.market_value == null || item.currency !== 'KRW').map((item, index) => (
                  <p key={index} className="break-all text-caption">{item.product_name} · {item.market_value == null ? '평가액 없음' : item.market_value + ' ' + item.currency}</p>
                ))}
              </div>
            )
          })}
          {!data.items.length && <EmptyState message="현재 보유 종목이 없습니다" />}
        </div>}
    </NetWorthCard>
  )
}
