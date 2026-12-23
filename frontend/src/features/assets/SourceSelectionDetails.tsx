import { Badge } from '../../ds/Badge'
import type { SelectedInvestments } from '../../types/sourcePolicy'
import { SOURCE_LABEL, sourceBasis, sourceMoney, sourceReason, sourceTime, syncStatus } from './sourcePresentation'
import { Gap } from '../../ds/layout'
import { formatDateKo } from '../analysis/periods'

export function SourceSelectionDetails({ data }: { data: SelectedInvestments }) {
  return (
    <div className="flex flex-col gap-3 text-caption">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
        <span>뱅크샐러드 스냅샷 {data.banksalad_snapshot_date ? formatDateKo(data.banksalad_snapshot_date) : '없음'}</span>
        <span>조회 기준일 {formatDateKo(data.as_of_date)}</span>
        {data.mixed_dates && <Badge variant="estimate">추정 (기준일이 서로 다름)</Badge>}
      </p>
      {data.warnings.length > 0 && <ul className="list-disc space-y-1 pl-4 text-warn">{data.warnings.map((warning) => <li key={warning}>{sourceReason(warning)}</li>)}</ul>}
      <p className="text-muted-foreground">투자 기록: 원본 {data.coverage.raw}건<Gap />선택 {data.coverage.selected}건<Gap />제외 {data.coverage.excluded}건<Gap />숨김 {data.coverage.hidden}건<Gap />계좌 연결 확인 {data.coverage.confirmed}건<Gap />확인할 점 {data.coverage.conflicted}묶음<Gap />오래됨 {data.coverage.stale}묶음</p>
      {data.accounts.length === 0 ? <p className="text-muted-foreground">아직 선택할 투자 계좌가 없습니다.</p> : (
        <ul className="divide-y divide-ui-border">
          {data.accounts.map((account) => (
            <li key={account.account_key} className="space-y-1 py-3 first:pt-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="break-words">{account.broker ?? '투자'} 계좌 묶음</strong>
                <span className="tnum">{account.conflicts.some((reason) => ['missing_valuation', 'instrument_mapping_ambiguous', 'currency_mismatch'].includes(reason)) ? '확인된 소계 ' : ''}{sourceMoney(account.market_value)}</span>
              </div>
              <p>설정 {SOURCE_LABEL[account.configured_source]} → 적용 {account.effective_source ? SOURCE_LABEL[account.effective_source] : '미선택'}<Gap />{sourceBasis(account.configured_source_basis)}</p>
              <p className="text-muted-foreground">{account.valuation_precision === 'observation_proxy' ? '조회 시각 (평가시각 미제공)' : '평가 시점'} {sourceTime(account.valuation_at, account.valuation_precision === 'observation_proxy' ? 'timestamp' : account.valuation_precision ?? (account.effective_source === 'banksalad_snapshot' ? 'date' : 'timestamp'))}<Gap />수집 시점 {sourceTime(account.ingested_at)}</p>
              {account.observed_at && <p className="text-muted-foreground">원본 기록 시점 {sourceTime(account.observed_at)}</p>}
              {account.configured_source === 'toss_securities_api' && <p className="text-muted-foreground">토스 최근 수집 {sourceTime(account.last_attempt_at ?? null)} ({syncStatus(account.last_attempt_status)})<Gap />마지막 정상 수집 {sourceTime(account.last_success_at ?? null)}</p>}
              <p className="text-muted-foreground">보유 {account.holdings_count}건 {account.is_stale && <Badge variant="warn">오래된 값</Badge>}</p>
              {account.fallback_reason && <p className="text-warn">대신 쓴 이유: {sourceReason(account.fallback_reason)}</p>}
              {account.conflicts.length > 0 && <p className="text-warn">확인 필요: {account.conflicts.map(sourceReason).join(', ')}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
