import { useState } from 'react'
import { TrendingUp } from 'lucide-react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { TextInput } from '../../ds/Field'
import { ItemTitle, Panel, Section } from '../../ds/layout'
import { Pick } from '../../ds/Pick'
import { RowsSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { useApplySourcePolicy, usePreviewSourcePolicy, useSelectedInvestments, useSourcePolicy } from '../../hooks/useSourcePolicy'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { InvestmentSource, SourcePolicyFields, SourcePolicyPreview } from '../../types/sourcePolicy'
import { SourceSelectionDetails } from '../assets/SourceSelectionDetails'
import { sourceMoney, sourceTime } from '../assets/sourcePresentation'
import { SettingField, SettingFoot, SettingRow } from '../settings/SettingRow'
import { TossIntegrationPanel } from './TossIntegrationPanel'

const SOURCES = [{ value: 'banksalad_snapshot', label: '뱅크샐러드' }, { value: 'toss_securities_api', label: '토스증권' }] as const satisfies ReadonlyArray<{ value: InvestmentSource; label: string }>
const ACCOUNT_GRID = 'md:grid-cols-[minmax(0,1fr)_230px_130px]'
const isToss = (broker: string | null | undefined) => broker?.replace(/\s/g, '') === '토스증권'
function policyFields(policy: SourcePolicyFields): SourcePolicyFields {
  return { global_source: policy.global_source, investment_source: policy.investment_source, stale_after_days: policy.stale_after_days, account_overrides: policy.account_overrides }
}

export function SourcePolicyEditor() {
  const hasWrite = useWriteAccess()
  const policyQuery = useSourcePolicy()
  const selected = useSelectedInvestments()
  const previewMutation = usePreviewSourcePolicy()
  const applyMutation = useApplySourcePolicy()
  const [draft, setDraft] = useState<SourcePolicyFields | null>(null)
  const [preview, setPreview] = useState<SourcePolicyPreview | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [syncPending, setSyncPending] = useState(false)
  const effective = draft ?? (policyQuery.data ? policyFields(policyQuery.data) : null)
  const busy = previewMutation.isPending || applyMutation.isPending || syncPending
  const editable = hasWrite && !busy

  function edit(next: SourcePolicyFields) {
    setDraft(next)
    setPreview(null)
    setMessage(null)
  }

  async function runPreview() {
    if (!effective || !hasWrite) return
    if (!Number.isInteger(effective.stale_after_days) || effective.stale_after_days < 1 || effective.stale_after_days > 365) {
      setMessage('오래된 값으로 볼 날 수는 1~365일 사이 정수로 입력해 주세요.')
      return
    }
    setMessage(null)
    setPreview(null)
    try { setPreview(await previewMutation.mutateAsync(effective)) }
    catch { setMessage('바뀌는 내용을 불러오지 못했습니다. 다시 해 주세요.') }
  }

  async function apply() {
    if (!preview || !hasWrite) return
    try {
      await applyMutation.mutateAsync({ policy: policyFields(preview.policy), preview_token: preview.preview_token, confirmed: true })
      setDraft(null)
      setPreview(null)
      setMessage('고른 출처를 저장했습니다.')
      toast.success('고른 출처를 저장했습니다')
    } catch {
      setPreview(null)
      setMessage('저장하지 못했습니다. 그사이 자료나 설정이 바뀌었을 수 있으니 바뀌는 내용을 다시 봐 주세요.')
    }
  }

  const accountKeys = [...new Set([...(selected.data?.accounts.map((account) => account.account_key) ?? []), ...(effective?.account_overrides.map((override) => override.account_key) ?? [])])]

  const accountOf = (key: string) => selected.data?.accounts.find((account) => account.account_key === key)

  return (
    <>
      <Section title="계좌마다 쓸 출처" description="계좌마다 어느 쪽 값을 쓸지 정합니다. 원본과 지난 스냅샷은 바뀌지 않습니다."
        help="토스증권 투자만 바꿀 수 있고 나머지 증권사는 뱅크샐러드를 씁니다. 토스증권에서 온전히 받은 자료가 없으면 뱅크샐러드 값을 대신 씁니다. 뱅크샐러드에 계좌번호가 없으면 증권사 하나를 한 묶음으로 봅니다.">
        {policyQuery.isLoading || selected.isLoading ? <RowsSkeleton rows={3} height={67} /> : policyQuery.error || !effective ? (
          <Panel className="p-5"><ErrorState message="출처 설정을 불러오지 못했습니다" onRetry={() => void policyQuery.refetch()} /></Panel>
        ) : (
          <Panel>
            {accountKeys.length > 0 ? (
              <>
                <div aria-hidden="true" className={`hidden gap-x-4 border-b border-ui-border bg-bg-side px-[18px] py-2 text-caption text-muted-foreground md:grid ${ACCOUNT_GRID}`}><span>계좌</span><span>고른 출처</span><span className="text-right">평가액</span></div>
                <ul aria-label="계좌마다 쓸 출처">
                  {accountKeys.map((key) => {
                    const account = accountOf(key)
                    const name = account?.broker ?? '자료에 없는 계좌'
                    const override = effective.account_overrides.find((item) => item.account_key === key)?.source ?? 'default'
                    const choices = isToss(account?.broker) ? SOURCES : SOURCES.filter((source) => source.value === 'banksalad_snapshot' || source.value === override)
                    return (
                      <li key={key} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 border-t border-ui-border px-4 py-3 first:border-t-0 md:px-[18px] ${ACCOUNT_GRID}`}>
                        <ItemTitle icon={TrendingUp} title={name}
                          sub={account ? <span className="inline-flex flex-wrap items-center gap-1.5">{account.valuation_at ? `${sourceTime(account.valuation_at, account.valuation_precision === 'observation_proxy' ? 'timestamp' : account.valuation_precision ?? 'date').replace(' (날짜 기준)', '')} ${account.valuation_precision === 'observation_proxy' ? '조회' : '기준'}` : '기준 시각 없음'}{account.is_stale ? <Badge variant="warn">오래된 값</Badge> : null}</span> : undefined} />
                        <div className="col-span-2 row-start-2 md:col-span-1 md:row-start-auto">
                          <Pick label={`${name} 출처`} disabled={!editable} value={override} options={[{ value: 'default', label: '기본대로' }, ...choices]} onChange={(source) => edit({
                            ...effective,
                            account_overrides: [...effective.account_overrides.filter((item) => item.account_key !== key), ...(source === 'default' ? [] : [{ account_key: key, source }])],
                          })} />
                        </div>
                        <p className="tnum text-right text-label font-semibold">{account ? sourceMoney(account.market_value) : '평가액 없음'}</p>
                      </li>
                    )
                  })}
                </ul>
              </>
            ) : null}
            <SettingRow title="토스증권의 기본 출처" description="‘기본대로’로 둔 토스증권 계좌에 씁니다. 다른 증권사는 언제나 뱅크샐러드입니다." className={accountKeys.length > 0 ? 'first:border-t' : undefined}>
              <Pick label="토스증권의 기본 출처" disabled={!editable} value={effective.investment_source} options={SOURCES} onChange={(source) => edit({ ...effective, investment_source: source })} />
            </SettingRow>
            <SettingField label="오래된 값으로 볼 날 수" unit="일" description="받은 날이 아니라 평가한 날부터 셉니다.">
              <TextInput className="text-right sm:w-28" type="number" min={1} max={365} disabled={!editable} value={Number.isNaN(effective.stale_after_days) ? '' : effective.stale_after_days} onChange={(event) => edit({ ...effective, stale_after_days: event.target.value === '' ? Number.NaN : Number(event.target.value) })} />
            </SettingField>
            {preview ? (
              <section aria-label="바뀌는 내용" className="grid gap-3 border-t border-ui-border bg-bg-side px-4 py-4 text-label md:px-[18px]">
                <h3 className="font-semibold">바뀌는 내용</h3>
                <p className="tnum">지금 순자산 추정 <span className="text-estimate">{sourceMoney(preview.current.estimated_net_worth)}</span> → <strong className="text-estimate">{sourceMoney(preview.proposed.estimated_net_worth)}</strong></p>
                <p className="tnum text-caption text-muted-foreground">출처를 바꿔 생기는 차이 {sourceMoney(preview.net_worth_delta)}. 투자 수익이 아닙니다.</p>
                <details><summary className="cursor-pointer font-medium">바꾼 뒤 계좌마다 쓰는 자료</summary><div className="mt-2.5"><SourceSelectionDetails data={preview.proposed} /></div></details>
                <p className="text-caption text-muted-foreground">평가 시점이 다르고 계좌 사이 이체가 있으면 중복이나 누락이 생길 수 있습니다. 지난 스냅샷과 성과 비교에는 넣지 않습니다.</p>
              </section>
            ) : null}
            <SettingFoot note={message ? <p role="status">{message}</p> : !hasWrite ? <span className="text-warn">읽기만 할 수 있습니다. 출처를 바꾸려면 쓰기 권한이 필요합니다.</span> : '바뀌는 내용을 본 뒤에 적용합니다.'}>
              <Button variant={preview ? 'outline' : 'default'} disabled={!editable} onClick={() => void runPreview()}>{previewMutation.isPending ? '불러오는 중…' : '바뀌는 내용 보기'}</Button>
              {preview ? <Button disabled={!editable} onClick={() => void apply()}>{applyMutation.isPending ? '저장 중…' : '이대로 적용'}</Button> : null}
            </SettingFoot>
          </Panel>
        )}
      </Section>
      <TossIntegrationPanel disabled={previewMutation.isPending || applyMutation.isPending} onSyncStateChange={(pending) => {
        setSyncPending(pending)
        if (pending) { setPreview(null); setMessage(null) }
      }} />
    </>
  )
}
