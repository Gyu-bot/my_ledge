import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { ConfirmDanger } from '../../ds/ConfirmDanger'
import { Gap, Panel } from '../../ds/layout'
import { toast } from '../../ds/toastStore'
import { useResetData, useRollbackPoints, useRollbackUpload } from '../../hooks/useUpload'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import type { DataResetScope, UploadRollbackPoint } from '../../types/upload'
import { formatDateKo } from '../analysis/periods'
import { writeErrorMessage } from '../analysis/text'

const TABLE_LABELS: Record<string, string> = {
  transactions: '거래',
  asset_snapshots: '자산 스냅샷',
  insurance_contracts: '보험',
  investments: '투자',
  loans: '대출',
  user_profile_snapshots: '고객 정보',
  installment_transaction_links: '할부 연결',
  loan_transaction_links: '대출 거래 연결',
  purchase_gate_reviews: '구매 검토',
  asset_source_runs: '자산 수집 기록',
  asset_source_observations: '자산 수집 기록',
  settlement_matches: '정산 연결',
  loan_accounts: '대출 계좌',
}

const RESET: Record<DataResetScope, { label: string; note: string }> = {
  transactions_only: { label: '거래만 초기화', note: '거래만 지우고 스냅샷은 둡니다.' },
  transactions_and_snapshots: { label: '거래 + 스냅샷 초기화', note: '거래, 스냅샷, 자산 수집 기록, 계좌 연결, 투자 자료 설정을 지웁니다.' },
}

/** 되돌리기와 초기화. 평소에는 접혀 있고, 확인 문구를 넣어야 실행된다. */
export function ImportDangerZone() {
  const hasWrite = useWriteAccess()
  const reset = useResetData()
  const rollbackPoints = useRollbackPoints()
  const rollback = useRollbackUpload()
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<DataResetScope>('transactions_only')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [point, setPoint] = useState<UploadRollbackPoint | null>(null)
  const [step, setStep] = useState<'first' | 'changes'>('first')
  const available = rollbackPoints.data?.find((item) => item.can_rollback)

  async function runReset() {
    try {
      await reset.mutateAsync(scope)
      toast.success(`${RESET[scope].label}를 마쳤습니다`)
      setConfirmOpen(false)
    } catch (error) {
      toast.error('초기화하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  async function runRollback(acceptChanges: boolean) {
    if (!point || !hasWrite) return
    try {
      await rollback.mutateAsync({ uploadId: point.upload_id, acceptChanges })
      setPoint(null)
      toast.success('가져오기를 되돌렸습니다')
    } catch (error) {
      setPoint(null)
      // 확인하는 사이 장부가 바뀌었으면 되돌릴 지점을 다시 읽는다.
      void rollbackPoints.refetch()
      toast.error('가져오기를 되돌리지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  return (
    <section aria-label="위험한 작업" className="grid min-w-0 gap-3">
      <Button variant="outline" className="justify-self-start" aria-expanded={open} aria-controls="danger-actions" onClick={() => setOpen((value) => !value)}>
        <TriangleAlert aria-hidden="true" className="size-4" />{open ? '위험한 작업 닫기' : '위험한 작업 열기'}
      </Button>
      {open ? (
        <Panel id="danger-actions" className="border-expense-border">
          <div className="grid items-center gap-3 px-4 py-4 md:grid-cols-[minmax(0,1fr)_auto] md:px-[18px]">
            <div className="min-w-0">
              <h3 className="text-label font-semibold">가장 최근 가져오기 되돌리기</h3>
              {available ? <p className="tnum break-words text-caption text-muted-foreground">{available.filename ?? '이름 없는 파일'}<Gap />스냅샷 날짜 {formatDateKo(available.snapshot_date)}<Gap />{available.created_at?.slice(0, 16).replace('T', ' ') ?? '반영 시각 기록 없음'}에 반영</p>
                : <p className="text-caption text-muted-foreground">지금 되돌릴 수 있는 가져오기가 없습니다.</p>}
              <p className="text-caption text-muted-foreground">마지막에 반영한 파일 하나만, 그 뒤에 다른 파일을 가져오지 않았을 때 되돌립니다.</p>
            </div>
            {available ? <Button variant="outline" className="justify-self-start text-expense" disabled={!hasWrite || rollback.isPending} onClick={() => { setStep('first'); setPoint(available) }}>되돌리기</Button> : null}
          </div>
          <div className="grid gap-3 border-t border-ui-border px-4 py-4 md:px-[18px]">
            <div><h3 className="text-label font-semibold">자료 초기화</h3><p className="text-caption text-muted-foreground">다시 살릴 수 없습니다. 가져온 기록은 남습니다.</p></div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(Object.keys(RESET) as DataResetScope[]).map((item) => (
                <button key={item} type="button" aria-pressed={scope === item} onClick={() => setScope(item)}
                  className={cn('rounded-md border px-3 py-2.5 text-left text-caption', scope === item ? 'border-expense bg-expense-bg text-expense' : 'border-ui-border text-text-secondary hover:bg-bg-hover')}>
                  <span className="block font-semibold">{scope === item ? '✓ ' : ''}{RESET[item].label}</span>
                  <span className="block">{RESET[item].note}</span>
                </button>
              ))}
            </div>
            <Button variant="destructive" className="justify-self-start" disabled={!hasWrite} onClick={() => setConfirmOpen(true)}>초기화 실행</Button>
          </div>
        </Panel>
      ) : null}

      {point ? (
        <ConfirmDanger
          key={`${point.upload_id}-${step}`}
          open
          onClose={() => setPoint(null)}
          title={step === 'first' ? '가져오기 되돌리기' : '이후 변경도 되돌리기'}
          description={step === 'first'
            ? '이 파일을 반영하기 직전으로 장부를 되돌립니다. 그때 넣거나 고친 거래와 스냅샷이 원래대로 돌아갑니다.'
            : `반영한 뒤에 바뀐 내용(${point.changed_tables.map((table) => TABLE_LABELS[table] ?? '그 밖의 기록').join(', ')})도 함께 사라집니다`}
          confirmPhrase={step === 'first' ? '가져오기 되돌리기' : '이후 변경도 되돌리기'}
          confirmLabel={step === 'first' && point.changed_tables.length > 0 ? '다음' : '되돌리기 실행'}
          pending={rollback.isPending}
          onConfirm={() => {
            if (step === 'first' && point.changed_tables.length > 0) setStep('changes')
            else void runRollback(step === 'changes')
          }}
        />
      ) : null}
      <ConfirmDanger
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={RESET[scope].label}
        description={scope === 'transactions_and_snapshots'
          ? '거래와 자산·보험·투자·대출 스냅샷을 모두 지웁니다. 자산 수집 기록, 계좌 연결, 투자 자료 설정도 함께 지웁니다.'
          : '거래만 지웁니다. 자산 스냅샷은 그대로 둡니다.'}
        confirmPhrase={RESET[scope].label}
        confirmLabel="초기화 실행"
        pending={reset.isPending}
        onConfirm={() => void runReset()}
      />
    </section>
  )
}
