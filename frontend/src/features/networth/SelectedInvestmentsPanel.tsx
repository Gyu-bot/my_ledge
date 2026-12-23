import { Gap, Figures, FiguresSkeleton, Panel, Section } from '../../ds/layout'
import { Skeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { useSelectedInvestments } from '../../hooks/useSourcePolicy'
import { SourceSelectionDetails } from '../assets/SourceSelectionDetails'
import { SOURCE_LABEL, sourceMoney } from '../assets/sourcePresentation'
import { formatDateKo } from '../analysis/periods'

/** 고른 출처로 본 지금 투자. 기록된 스냅샷이 아닌 참고값이라 자산·부채가 아니라 출처 설정 옆에 둔다(T061). */
export function SelectedInvestmentsPanel() {
  const selected = useSelectedInvestments()
  const data = selected.data
  const names = new Map(data?.accounts.map((account) => [account.account_key, account.broker ?? '투자 계좌']))
  return (
    <Section title="고른 출처로 본 투자" description="지난 스냅샷과 따로 보는 참고값입니다. 지난 스냅샷 그래프는 바뀌지 않습니다."
      help="스냅샷과 투자 평가 시점은 다를 수 있습니다. 시점 사이의 이체로 중복·누락이 생길 수 있어 투자 성과나 수익률로 해석하지 않습니다. 연결이나 예수금 범위를 확인할 수 없으면 추정 총액을 내지 않습니다.">
      {selected.isLoading ? <div className="grid gap-3.5"><FiguresSkeleton labels={['투자 평가액', '기준 시각', '스냅샷 순자산', '지금 순자산 추정']} /><Skeleton className="h-5 w-52" /><Skeleton className="h-5 w-24" /></div> : selected.error || !data ? <Panel className="p-5"><ErrorState message="고른 출처의 투자를 불러오지 못했습니다" onRetry={() => void selected.refetch()} /></Panel> : (
        <>
          <Figures label="고른 출처로 본 투자" items={[
            { label: data.investment_total_complete ? '투자 평가액' : '확인된 평가액만 더한 값', value: sourceMoney(data.investment_total), note: data.investment_total_complete ? '고른 출처 기준' : '전체 합계가 아님' },
            { label: '기준 시각', value: data.mixed_dates ? '서로 다름' : '같음', note: `스냅샷 ${data.banksalad_snapshot_date ? formatDateKo(data.banksalad_snapshot_date) : '없음'}` },
            { label: '스냅샷 순자산', value: sourceMoney(data.confirmed_net_worth) },
            { label: '지금 순자산 추정', value: sourceMoney(data.estimated_net_worth), tone: 'estimate', note: data.estimated_net_worth == null ? '범위를 확인할 수 없음' : '투자만 고른 출처로 바꾼 값' },
          ]} />
          <details className="text-label">
            <summary className="cursor-pointer font-medium">계좌마다 쓴 자료와 확인할 점</summary>
            <Panel className="mt-2.5 p-4 md:p-[18px]"><SourceSelectionDetails data={data} /></Panel>
          </details>
          {data.items.length > 0 ? (
            <details className="text-label">
              <summary className="cursor-pointer font-medium">보유 항목 {data.items.length}개</summary>
              <Panel className="mt-2.5"><ul aria-label="보유 항목">{data.items.map((item, index) => (
                <li key={`${item.account_key}:${item.instrument_key}:${index}`} className="flex flex-wrap items-center justify-between gap-2 border-t border-ui-border px-4 py-2.5 first:border-t-0 md:px-[18px]">
                  <div className="min-w-0"><p className="break-words font-semibold">{item.product_name}</p><p className="text-caption text-muted-foreground">{names.get(item.account_key) ?? '투자 계좌'}<Gap />{SOURCE_LABEL[item.source]}</p></div>
                  <span className="tnum font-semibold">{item.currency === 'KRW' ? sourceMoney(item.market_value) : `${item.market_value ?? '정보 없음'} ${item.currency}`}</span>
                </li>
              ))}</ul></Panel>
            </details>
          ) : null}
        </>
      )}
    </Section>
  )
}
