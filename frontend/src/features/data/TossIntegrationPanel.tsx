import { Checkbox } from '../../components/ui/checkbox'
import { useState } from 'react'
import { Badge } from '../../ds/Badge'
import { Button } from '../../components/ui/button'
import { Panel, Section } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { useSyncTossIntegration, useTossIntegrationStatus } from '../../hooks/useTossIntegration'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { sourceTime, syncStatus } from '../assets/sourcePresentation'
import { SettingFoot, SettingRow } from '../settings/SettingRow'

const ERROR_MESSAGES: Record<string, string> = {
  credentials_not_configured: '백엔드에 토스증권 API 키를 설정해 주세요.',
  sync_in_progress: '이미 토스 자산을 조회하고 있습니다. 잠시 후 다시 확인해 주세요.',
  sync_cooldown: '요청 간격을 두고 다시 조회해 주세요.',
  authentication_failed: '토스증권 API 인증에 실패했습니다. 서버의 키 설정을 확인해 주세요.',
  access_denied: '토스증권 API 접근이 거절됐습니다. 허용 IP와 권한을 확인해 주세요.',
  rate_limited: '토스증권 API 요청 한도에 도달했습니다. 잠시 후 다시 조회해 주세요.',
  network_error: '토스증권 API에 연결하지 못했습니다. 네트워크 상태를 확인하고 다시 시도해 주세요.',
  network_timeout: '토스증권 API 응답이 지연됐습니다. 잠시 후 다시 조회해 주세요.',
  provider_error: '토스증권 API에서 오류가 발생했습니다. 잠시 후 다시 조회해 주세요.',
  invalid_response: '토스증권 응답 형식을 확인할 수 없어 수집을 완료하지 못했습니다.',
  single_account_required: '단일 계좌 연결은 토스 계좌가 하나일 때만 가능합니다.',
  unsupported_account: '현재 지원하지 않는 계좌 유형입니다.',
  unsupported_holdings_scope: '뱅크샐러드 투자 묶음에 조회 범위 밖의 자산이 있어 토스 API로 대체할 수 없습니다. 국내·미국 주식(ETF 포함)만 있는지 확인해 주세요.',
  invalid_fx_response: '원화 환산에 필요한 환율을 확인하지 못했습니다.',
  incomplete_holdings: '일부 보유 항목을 확인하지 못해 수집을 완료하지 못했습니다.',
  banksalad_toss_group_required: '뱅크샐러드의 토스증권 투자 묶음이 필요합니다. 뱅크샐러드 데이터를 먼저 가져와 주세요.',
  account_mapping_conflict: '기존 계좌 연결과 충돌하여 연결하지 않았습니다. 연결 설정을 확인해 주세요.',
  account_mapping_required: '조회는 완료됐지만 뱅크샐러드 계좌 묶음과의 연결 확인이 필요합니다.',
  account_mapping_ambiguous: '계좌 연결 범위가 불분명하여 연결하지 않았습니다.',
}

function errorMessage(code: string | null) {
  return (code && ERROR_MESSAGES[code]) || '토스 보유자산을 완전히 조회하지 못했습니다. 서버 설정을 확인하거나 잠시 후 다시 시도해 주세요.'
}

function requestErrorMessage(error: unknown) {
  if (error instanceof Error) {
    const code = Object.keys(ERROR_MESSAGES).find((candidate) => error.message.includes(`"${candidate}"`))
    if (code) return ERROR_MESSAGES[code]
  }
  return errorMessage(null)
}

interface Props {
  disabled: boolean
  onSyncStateChange: (pending: boolean) => void
}

export function TossIntegrationPanel({ disabled, onSyncStateChange }: Props) {
  const hasWrite = useWriteAccess()
  const status = useTossIntegrationStatus()
  const sync = useSyncTossIntegration()
  const [confirmed, setConfirmed] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const unavailable = disabled || !hasWrite || sync.isPending || !status.data?.configured || !!status.error || (status.data.cooldown_seconds > 0)

  async function refresh() {
    if (unavailable) return
    setMessage(null)
    onSyncStateChange(true)
    try {
      const result = await sync.mutateAsync({ confirm_single_account_mapping: !status.data?.mapping_connected && confirmed })
      if (result.status === 'success_complete') {
        setMessage(`토스증권 보유 항목 ${result.holdings_count}개를 받았습니다. ${result.mapping_connected ? '계좌 연결이 확인됐습니다. 출처는 위에서 바뀌는 내용을 본 뒤 적용해 주세요.' : '계좌 연결은 아직 확인되지 않아 합산에서 제외됩니다.'}${result.error_code ? ` ${errorMessage(result.error_code)}` : ''}`)
      } else {
        setMessage(`${syncStatus(result.status)}, ${errorMessage(result.error_code)} 마지막 완전한 정상 수집 결과를 유지합니다.`)
      }
    } catch (error) {
      setMessage(requestErrorMessage(error))
    } finally {
      onSyncStateChange(false)
    }
  }

  const attempt = status.data?.last_attempt
  return (
    <Section title="토스증권 연결"
      help={<div className="space-y-1">
        <p>API 키는 서버에서만 씁니다. 국내·미국 주식(ETF 포함)만 조회하며 채권·옵션·예수금은 포함하지 않습니다. 달러 자산은 따로 조회한 환율로 바꿉니다.</p>
        <p>토스가 평가 시각을 제공하지 않아 조회 시각 기준 추정으로 표시합니다. 자료를 받는 일과 출처를 고르는 일은 따로입니다.</p>
      </div>}>
      <Panel>
        {status.isLoading ? <div className="p-5"><ListSkeleton rows={2} /></div> : status.error || !status.data ? <div className="p-5"><ErrorState message="토스증권 연결 상태를 불러오지 못했습니다" onRetry={() => void status.refetch()} /></div> : <>
          <SettingRow title="서버의 API 키" description={status.data.configured ? undefined : <span className="text-warn">서버에 토스증권 API 키를 설정한 뒤 새로 고쳐 주세요.</span>}>
            {status.data.configured ? <span className="text-label text-muted-foreground">설정됨</span> : <Badge variant="warn">설정 안 됨</Badge>}
          </SettingRow>
          <SettingRow title="계좌 연결" description={status.data.mapping_connected ? undefined : '확인하기 전에는 합산에서 뺍니다.'} help="뱅크샐러드의 토스증권 묶음과 이어진 상태입니다.">
            {status.data.mapping_connected ? <span className="text-label text-muted-foreground">확인됨</span> : <Badge variant="warn">확인 안 됨</Badge>}
          </SettingRow>
          {attempt ? (
            <SettingRow title="마지막으로 받은 때" description={<><p className="tnum">{sourceTime(attempt.observed_at)}</p>{attempt.error_code ? <p className="text-warn">{errorMessage(attempt.error_code)}</p> : null}</>}>
              {attempt.status === 'success_complete' ? <span className="text-label text-muted-foreground">{syncStatus(attempt.status)}</span> : <Badge variant="warn">{syncStatus(attempt.status)}</Badge>}
            </SettingRow>
          ) : null}
          {!status.data.mapping_connected ? (
            <label className="flex items-start gap-2 border-t border-ui-border px-4 py-3 text-label md:px-[18px]">
              <Checkbox className="mt-0.5 shrink-0" checked={confirmed} disabled={unavailable} onCheckedChange={(value) => setConfirmed(value === true)} />
              <span>내 토스 계좌는 하나이며, 뱅크샐러드의 토스증권 투자 묶음과 같은 계좌이고 이 묶음에는 국내·미국 주식(ETF 포함)만 있습니다</span>
            </label>
          ) : null}
          <SettingFoot note={status.data.cooldown_seconds > 0 ? `${status.data.cooldown_seconds}초 뒤에 다시 받을 수 있습니다.` : null}>
            <Button variant="outline" disabled={unavailable} onClick={() => void refresh()}>{sync.isPending ? '받는 중…' : '지금 다시 받기'}</Button>
          </SettingFoot>
        </>}
      </Panel>
      {message ? <p role="status" className="text-caption text-muted-foreground">{message}</p> : null}
    </Section>
  )
}
