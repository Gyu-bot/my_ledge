import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, FileSpreadsheet, Upload } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Badge } from '../../ds/Badge'
import { Field, TextInput } from '../../ds/Field'
import { ListSkeleton } from '../../ds/Skeleton'
import { EmptyState, ErrorState } from '../../ds/States'
import { IconCircle, ItemTitle, PageBody, Panel, Section } from '../../ds/layout'
import { toast } from '../../ds/toastStore'
import { useReadDataStatus } from '../../hooks/useMetrics'
import { useApplyUploadPreview, useUploadLogs, useUploadPreview } from '../../hooks/useUpload'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { cn } from '../../lib/utils'
import { PageHeader } from '../../shell/PageHeader'
import type { UploadApplyResponse, UploadLogResponse, UploadPreviewResponse } from '../../types/upload'
import { formatDateKo } from '../analysis/periods'
import { loadErrorMessage, writeErrorMessage } from '../analysis/text'
import { uploadStatus } from '../workbench/uploadLabels'
import { ImportDangerZone } from './ImportDangerZone'
import { ImportPreviewPanel } from './ImportPreviewPanel'
import { canApplyChange, changeKey, selectionFromChange } from './importPreviewModel'
import { snapshotDateFromFilename } from './uploadFilename'

const STEPS = ['파일 고르기', '날짜 확인', '바뀌는 내용 보기', '반영']

function Steps({ current }: { current: number }) {
  return (
    <ol aria-label="가져오기 단계" className="grid grid-cols-4 gap-2">
      {STEPS.map((step, index) => (
        <li key={step} aria-current={index === current ? 'step' : undefined} className={cn('grid content-start gap-1.5 text-caption', index === current ? 'font-semibold' : 'text-muted-foreground')}>
          <i aria-hidden="true" className={cn('h-[5px] rounded-full', index < current ? 'bg-accent' : index === current ? 'bg-cell-past' : 'bg-cell-rest')} />
          <span>{index < current ? '✓ ' : ''}{step}</span>
        </li>
      ))}
    </ol>
  )
}

const STATUS_MARK: Record<string, string> = { success: '✓ ', partial: '! ', failed: '! ' }

function LogRow({ log }: { log: UploadLogResponse }) {
  const status = uploadStatus(log.status)
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 border-t border-ui-border px-4 py-3 first:border-t-0 md:grid-cols-[170px_104px_minmax(0,1fr)] md:px-[18px]">
      <span className="tnum text-label">{log.uploaded_at.slice(0, 16).replace('T', ' ')}</span>
      <span className="text-right md:text-left"><Badge variant={status.variant}>{STATUS_MARK[log.status ?? ''] ?? ''}{status.label}</Badge></span>
      <span className="col-span-2 min-w-0 text-caption text-muted-foreground md:col-span-1">
        <span className="block break-all text-label text-foreground">{log.filename ?? '이름 없는 파일'}</span>
        <span className="tnum">새 거래 {log.tx_new ?? 0}건 · 건너뜀 {log.tx_skipped ?? 0}건 · {log.snapshot_date ? `스냅샷 날짜 ${formatDateKo(log.snapshot_date)}` : '스냅샷 날짜 없음'}</span>
      </span>
    </li>
  )
}

export function ImportPage() {
  const hasWrite = useWriteAccess()
  const previewUpload = useUploadPreview()
  const applyPreview = useApplyUploadPreview()
  const logs = useUploadLogs(10)
  const dataStatus = useReadDataStatus()

  const [file, setFile] = useState<File | null>(null)
  const [snapshotDate, setSnapshotDate] = useState('')
  const [dateFromName, setDateFromName] = useState(false)
  const [preview, setPreview] = useState<UploadPreviewResponse | null>(null)
  const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<string>>(new Set())
  const [applied, setApplied] = useState<UploadApplyResponse | null>(null)

  function clearPreview() {
    setPreview(null)
    setSelectedKeys(new Set())
  }

  function startOver() {
    setFile(null)
    setSnapshotDate('')
    setDateFromName(false)
    setApplied(null)
    clearPreview()
  }

  function selectFile(nextFile: File) {
    const derivedDate = snapshotDateFromFilename(nextFile.name)
    setFile(nextFile)
    setSnapshotDate(derivedDate ?? '')
    setDateFromName(derivedDate !== null)
    setApplied(null)
    clearPreview()
  }

  async function runPreview() {
    if (!file || !snapshotDate) return
    try {
      const result = await previewUpload.mutateAsync({ file, snapshotDate })
      setPreview(result)
      setSelectedKeys(new Set(result.safe_changes.filter(canApplyChange).map(changeKey)))
    } catch (error) {
      toast.error('바뀌는 내용을 읽지 못했습니다', { description: previewErrorMessage(error) })
    }
  }

  async function runApply() {
    if (!file || !snapshotDate || !preview) return
    const selections = [...preview.safe_changes, ...preview.review_required_changes]
      .filter((change) => selectedKeys.has(changeKey(change)))
      .map(selectionFromChange)
      .filter((selection) => selection !== null)
    if (selections.length === 0) return
    try {
      const result = await applyPreview.mutateAsync({ file, snapshotDate, selections })
      startOver()
      setApplied(result)
      toast.success('고른 내용을 반영했습니다')
    } catch (error) {
      toast.error('반영하지 못했습니다', { description: writeErrorMessage(error) })
    }
  }

  const step = applied ? 3 : preview ? 2 : file ? 1 : 0
  const coverage = dataStatus.data?.data.transaction_coverage

  return (
    <>
      <PageHeader title="가져오기" lead="뱅크샐러드에서 내보낸 파일을 올립니다. 반영하기 전에 바뀌는 내용을 먼저 보여 줍니다." />
      <PageBody>
        <Section level={3} title="엑셀 가져오기">
          <Panel>
            <div className="px-4 py-4 md:px-[22px]"><Steps current={step} /></div>
            <div className="border-t border-ui-border bg-bg-side p-4 md:p-[22px]">
              {applied ? <Applied result={applied} onAgain={startOver} />
                : preview ? (
                  <ImportPreviewPanel preview={preview} selectedKeys={selectedKeys} pending={applyPreview.isPending} hasWrite={hasWrite}
                    onToggle={(key) => setSelectedKeys((current) => {
                      const next = new Set(current)
                      if (!next.delete(key)) next.add(key)
                      return next
                    })}
                    onApply={() => void runApply()} onCancel={clearPreview} />
                ) : file ? (
                  <div className="grid gap-4">
                    <ItemTitle icon={FileSpreadsheet} title={<span className="break-all">{file.name}</span>} sub="고른 파일" />
                    <div className="flex flex-wrap items-end gap-3">
                      <Field label="스냅샷 날짜 (필수)" hint={!snapshotDate ? '날짜를 넣어야 다음으로 갑니다' : dateFromName ? '파일 이름의 마지막 날짜를 넣었습니다' : undefined}>
                        <TextInput type="date" value={snapshotDate} onChange={(event) => { setSnapshotDate(event.target.value); setDateFromName(false) }} />
                      </Field>
                    </div>
                    <p className="text-caption text-muted-foreground">자산과 대출 잔액이 이 날짜의 값으로 기록됩니다.</p>
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={!hasWrite || !snapshotDate || previewUpload.isPending} onClick={() => void runPreview()}>{previewUpload.isPending ? '읽는 중…' : '바뀌는 내용 보기'}</Button>
                      <Button variant="outline" disabled={previewUpload.isPending} onClick={startOver}>다른 파일 고르기</Button>
                    </div>
                  </div>
                ) : <FileDrop onSelect={selectFile} />}
            </div>
          </Panel>
          {!hasWrite ? <p className="text-caption text-warn">! 쓰기 권한이 없어 파일을 반영할 수 없습니다.</p> : null}
        </Section>

        <Section level={3} title="가져온 기록" description={coverage ? `최근 10건 · 거래는 ${formatDateKo(coverage.first_transaction_date ?? null)}부터 ${formatDateKo(coverage.transaction_as_of ?? null)}까지` : '최근 10건'}>
          <Panel>
            {logs.isLoading ? <div className="p-5"><ListSkeleton rows={4} /></div>
              : logs.error ? <ErrorState message={loadErrorMessage(logs.error)} onRetry={() => void logs.refetch()} />
                : logs.data?.items.length ? <ul aria-label="가져온 기록">{logs.data.items.map((log) => <LogRow key={log.id} log={log} />)}</ul>
                  : <EmptyState message="가져온 기록이 없습니다" />}
          </Panel>
        </Section>
        <ImportDangerZone />
      </PageBody>
    </>
  )
}

function FileDrop({ onSelect }: { onSelect: (file: File) => void }) {
  return (
    <label
      className="grid cursor-pointer place-items-center gap-2 rounded-xl border-[1.5px] border-dashed border-input bg-card px-4 py-9 text-center focus-within:ring-2 focus-within:ring-ring hover:bg-bg-hover"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        const dropped = event.dataTransfer.files[0]
        if (dropped) onSelect(dropped)
      }}
    >
      <IconCircle icon={Upload} />
      <span className="text-label font-semibold">.xlsx 파일을 여기에 놓거나 눌러서 고르세요</span>
      <span className="text-caption text-muted-foreground">비밀번호가 걸린 파일도 그대로 올립니다. 최대 20MB</span>
      <input type="file" accept=".xlsx" className="sr-only" onChange={(event) => {
        const selected = event.target.files?.[0]
        if (selected) onSelect(selected)
      }} />
    </label>
  )
}

function Applied({ result, onAgain }: { result: UploadApplyResponse; onAgain: () => void }) {
  const { summary, snapshots } = result
  return (
    <div role="status" className="grid gap-4">
      <ItemTitle icon={Check} title={`고른 ${summary.selected_change_count}건을 반영했습니다`}
        sub={`장부에 적은 변경 ${summary.applied_change_count}건 · 스냅샷 자산 ${snapshots.asset_snapshots}건 · 보험 ${snapshots.insurance_contracts}건 · 투자 ${snapshots.investments}건 · 대출 ${snapshots.loans}건`} />
      <div className="flex flex-wrap gap-2">
        <Button asChild><Link to="/cleanup/inbox">분류하러 가기</Link></Button>
        <Button asChild variant="outline"><Link to="/">홈 보기</Link></Button>
        <Button variant="outline" onClick={onAgain}>다른 파일 가져오기</Button>
      </div>
    </div>
  )
}

function previewErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (message.startsWith('401')) return 'API 키가 없거나 맞지 않습니다.'
  if (message.startsWith('413')) return '파일이 20MB보다 큽니다.'
  if (/^4(00|22)/.test(message)) return '뱅크샐러드에서 내보낸 .xlsx 파일이 맞는지, 저장된 비밀번호가 맞는지 확인해 주세요.'
  return '잠시 뒤 다시 해 주세요.'
}
