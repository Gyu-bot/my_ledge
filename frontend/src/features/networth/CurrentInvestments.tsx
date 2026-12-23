import { InfoTooltip } from '../../components/ui/info-tooltip'
import { formatNetWon, formatPct } from '../../ds/format'
import { Panel } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { useSelectedInvestments } from '../../hooks/useSourcePolicy'
import { InvestmentSourceNotes } from '../assets/InvestmentSourceNotes'
import { sourceMoney } from '../assets/sourcePresentation'

/** 계좌별로 선택된 한 곳의 현재 평가액. 과거 순자산과 결산은 뱅크샐러드 기록을 유지한다. */
export function CurrentInvestments() {
  const query = useSelectedInvestments()
  const data = query.data
  if (query.isLoading) return <Panel className="p-4 md:p-5"><ListSkeleton rows={4} /></Panel>
  if (query.error || !data) return <Panel className="p-4 md:p-5"><ErrorState message="현재 투자 내역을 불러오지 못했습니다." onRetry={() => void query.refetch()} /></Panel>
  const total = data.investment_total_complete ? Number(data.investment_total) : 0
  const usesApi = data.accounts.some((account) => account.effective_source === 'toss_securities_api')
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-label">
        <p className="flex items-center gap-1">{data.investment_total_complete ? '투자 평가액' : '확인된 평가액 소계'} <span className="tnum font-semibold">{sourceMoney(data.investment_total)}</span>
          <InfoTooltip label="투자 평가액" content="계좌마다 고른 한 곳의 평가액만 셉니다. 위의 순자산은 뱅크샐러드 기록이라 합계가 다를 수 있습니다." /></p>
        {usesApi && <p className="text-estimate">현재 추정 순자산 <span className="tnum font-semibold">{sourceMoney(data.estimated_net_worth)}</span></p>}
      </div>
      {!data.items.length ? <Panel className="p-4 md:p-5"><EmptyState message="현재 보유 종목이 없습니다" /></Panel> : null}
      {data.accounts.map((account) => {
        const rows = data.items.filter((item) => item.account_key === account.account_key)
        return (
          <Panel key={account.account_key}>
            <div className="border-b border-ui-border bg-muted/50 px-4 py-2.5 md:px-[18px]"><InvestmentSourceNotes account={account} /></div>
            <ul>
              {rows.map((item, index) => {
                const won = item.market_value != null && item.currency === 'KRW' ? Number(item.market_value) : null
                const rate = item.return_rate == null ? null : Number(item.return_rate)
                return (
                  <li key={`${item.instrument_key}:${index}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-ui-border px-4 py-3 first:border-t-0 md:px-[18px]">
                    <p className="min-w-0 break-words text-label font-semibold">{item.product_name}{won != null && total > 0 ? <span className="tnum block text-caption font-normal text-muted-foreground">투자 평가액의 {formatPct(won / total * 100)}</span> : null}</p>
                    {won == null ? <p className="tnum text-right text-label text-muted-foreground">{item.market_value == null ? '평가액 없음' : `${item.market_value} ${item.currency}`}</p> : <div className="tnum text-right">
                      <p className="text-label font-semibold">{formatNetWon(won)}</p>
                      {rate != null ? <p className={`text-caption ${rate >= 0 ? 'text-income' : 'text-expense'}`}>수익률 {rate >= 0 ? '+' : ''}{rate.toFixed(1)}%</p> : null}
                    </div>}
                  </li>
                )
              })}
            </ul>
          </Panel>
        )
      })}
      {usesApi && data.estimated_net_worth == null && <p className="text-caption text-warn">교체할 자산 범위나 평가액을 확정할 수 없어 순자산 추정을 보류했습니다.</p>}
      {data.mixed_dates && <p className="text-caption text-warn">평가일이 다릅니다. 시점 사이의 이체로 중복이나 누락이 생길 수 있습니다.</p>}
    </div>
  )
}
