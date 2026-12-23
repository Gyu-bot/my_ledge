import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { TextInput } from '../../ds/Field'
import { PageBody, Panel, Section } from '../../ds/layout'
import { ListSkeleton } from '../../ds/Skeleton'
import { ErrorState } from '../../ds/States'
import { toast } from '../../ds/toastStore'
import { useApplyMerchantAliasRules, useAutoClassificationSettings, useMerchantAliasRules, usePatchAutoClassificationSettings, useUpsertMerchantAliasRule } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { writeErrorMessage } from '../analysis/text'
import { SettingCheck, SettingRow } from '../settings/SettingRow'

const GRID = 'grid grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)] items-center gap-x-3 px-4 md:grid-cols-[minmax(0,1fr)_20px_minmax(0,1fr)_72px] md:gap-x-4 md:px-[18px]'
const Arrow = () => <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />

export function RulesPage() {
  const hasWrite = useWriteAccess()
  const settings = useAutoClassificationSettings()
  const patchSettings = usePatchAutoClassificationSettings()
  const aliasRules = useMerchantAliasRules()
  const upsertAlias = useUpsertMerchantAliasRule()
  const applyAlias = useApplyMerchantAliasRules()
  const [pattern, setPattern] = useState('')
  const [normalized, setNormalized] = useState('')
  const rules = aliasRules.data?.items ?? []

  async function saveAlias() {
    if (!pattern.trim() || !normalized.trim()) return
    try {
      await upsertAlias.mutateAsync({ alias_pattern: pattern.trim(), normalized_merchant: normalized.trim() })
      setPattern(''); setNormalized('')
      toast.success('규칙을 저장했습니다', { description: '지난 거래는 ‘지난 거래에 적용’을 눌러야 바뀝니다.' })
    } catch (error) { toast.error(writeErrorMessage(error)) }
  }

  async function applyAliases() {
    try {
      const result = await applyAlias.mutateAsync()
      toast.success(`지난 거래 ${result.updated.toLocaleString('ko-KR')}건의 거래처를 바꿨습니다`)
    } catch (error) { toast.error(writeErrorMessage(error)) }
  }

  async function toggleLoanRule(value: boolean) {
    try {
      await patchSettings.mutateAsync({ apply_loan_rules_on_upload: value })
      toast.success(value ? '가져온 뒤 대출 규칙을 적용합니다' : '가져온 뒤 대출 규칙을 적용하지 않습니다')
    } catch (error) { toast.error(writeErrorMessage(error)) }
  }

  return (
    <PageBody>
      <Section title="거래처 이름 정리" description="가져온 원문을 분석용 거래처로 바꿉니다. 직접 고친 이름은 바꾸지 않습니다."
        action={<Button variant="outline" disabled={!hasWrite || rules.length === 0 || applyAlias.isPending} onClick={() => void applyAliases()}>지난 거래에 적용</Button>}>
        {aliasRules.isLoading ? <Panel className="p-5"><ListSkeleton rows={3} /></Panel>
          : aliasRules.error ? <Panel className="p-5"><ErrorState message="규칙을 불러오지 못했습니다" onRetry={() => void aliasRules.refetch()} /></Panel> : (
          <Panel>
            <div aria-hidden="true" className={`${GRID} border-b border-ui-border bg-bg-side py-2 text-caption text-muted-foreground`}><span>원문에 이 글자가 있으면</span><span /><span>이 거래처로</span></div>
            {rules.length > 0 ? (
              <ul aria-label="거래처 이름 규칙">
                {rules.map((rule) => (
                  <li key={rule.id} className={`${GRID} border-t border-ui-border py-3 first:border-t-0`}>
                    <code className="break-all font-mono text-caption">{rule.alias_pattern}</code><Arrow /><span className="break-words text-label font-semibold">{rule.normalized_merchant}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="px-4 py-4 text-label text-muted-foreground md:px-[18px]">아직 정한 규칙이 없습니다.</p>}
            <form className={`${GRID} gap-y-2.5 border-t border-ui-border py-3`} onSubmit={(event) => { event.preventDefault(); void saveAlias() }}>
              <TextInput className="min-h-9 w-full text-label" aria-label="원문에 든 글자" placeholder="원문에 든 글자" disabled={!hasWrite} value={pattern} onChange={(event) => setPattern(event.target.value)} />
              <Arrow />
              <TextInput className="min-h-9 w-full text-label" aria-label="거래처 이름" placeholder="거래처 이름" disabled={!hasWrite} value={normalized} onChange={(event) => setNormalized(event.target.value)} />
              <Button type="submit" className="col-span-3 justify-self-end md:col-span-1" disabled={!hasWrite || !pattern.trim() || !normalized.trim() || upsertAlias.isPending}>추가</Button>
            </form>
          </Panel>
        )}
        {!hasWrite ? <p className="text-caption text-warn">읽기만 할 수 있습니다. 규칙을 바꾸려면 쓰기 권한이 필요합니다.</p> : null}
      </Section>
      <Section title="대출 상환 자동 연결">
        <Panel>
          <SettingRow title="가져온 뒤 대출 규칙 적용" description="거래처나 원문이 규칙과 같으면 대출 계좌에 연결합니다.">
            <SettingCheck label="적용함" name="가져온 뒤 대출 규칙 적용" disabled={!hasWrite || patchSettings.isPending || settings.isLoading} checked={settings.data?.apply_loan_rules_on_upload ?? false} onChange={(value) => void toggleLoanRule(value)} />
          </SettingRow>
          <SettingRow title="대출 규칙" description="어떤 거래를 어느 대출에 이을지 정합니다."><Button asChild size="sm" variant="outline"><Link to="/cleanup/loans">대출 연결로 가기</Link></Button></SettingRow>
        </Panel>
      </Section>
      <Section title="다른 화면에서 정하는 기준" description="지출의 조정 가능성과 정기 지급은 사람이 정합니다.">
        <Panel>
          <SettingRow title="카테고리마다 조정 가능 여부" description="거래마다 따로 정한 값이 먼저입니다."><Button asChild size="sm" variant="outline"><Link to="/cleanup/defaults">기본값으로 가기</Link></Button></SettingRow>
          <SettingRow title="정기 지급의 주기와 금액"><Button asChild size="sm" variant="outline"><Link to="/commitments">약정으로 가기</Link></Button></SettingRow>
        </Panel>
      </Section>
    </PageBody>
  )
}
