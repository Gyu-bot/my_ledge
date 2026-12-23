import { useState, type ReactNode } from 'react'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '../components/ui/alert-dialog'
import { Button } from '../components/ui/button'
import { TextInput } from './Field'

interface ConfirmDangerProps {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  /** 사용자가 그대로 입력해야 실행되는 확인 문구 */
  confirmPhrase: string
  confirmLabel: string
  pending?: boolean
  confirmDisabled?: boolean
  onConfirm: () => void
}

/** 파괴적 작업 — 확인 문구 타이핑 후 실행 (04-design-system.md §4.3) */
export function ConfirmDanger({
  open,
  onClose,
  title,
  description,
  confirmPhrase,
  confirmLabel,
  pending,
  confirmDisabled,
  onConfirm,
}: ConfirmDangerProps) {
  const [value, setValue] = useState('')
  const matched = value.trim() === confirmPhrase

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next && !pending) { setValue(''); onClose() } }}>
      <AlertDialogContent className="max-h-[calc(100dvh-2rem)] max-w-md space-y-0 overflow-y-auto">
        <AlertDialogTitle className="text-section">{title}</AlertDialogTitle>
        <AlertDialogDescription asChild><div className="mt-2 text-label text-muted-foreground">{description}</div></AlertDialogDescription>
        <label className="mt-3 block text-label">
          확인을 위해 <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono">{confirmPhrase}</code>을(를) 그대로 적어 주세요
          <TextInput className="mt-2 w-full" value={value} onChange={(event) => setValue(event.target.value)} />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <AlertDialogCancel asChild><Button variant="outline" disabled={pending}>닫기</Button></AlertDialogCancel>
          <Button variant="destructive" disabled={!matched || pending || confirmDisabled} onClick={onConfirm}>
            {pending ? '처리 중…' : confirmLabel}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
