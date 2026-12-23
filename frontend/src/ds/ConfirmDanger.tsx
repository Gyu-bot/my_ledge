import { useState, type ReactNode } from 'react'
import { Button } from '../components/ui/button'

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
  if (!open) return null
  const matched = value.trim() === confirmPhrase

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" aria-label="닫기" className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div role="alertdialog" aria-label={title} className="relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-lg border border-ui-border bg-card p-5 shadow-raised">
        <h2 className="text-section">{title}</h2>
        {description ? <div className="mt-2 text-label text-muted-foreground">{description}</div> : null}
        <div className="mt-3 text-label">
          확인을 위해 <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono">{confirmPhrase}</code>을(를) 그대로 적어 주세요
        </div>
        <input
          autoFocus
          className="mt-2 w-full rounded-md border min-h-9 border-border bg-card px-3 py-1.5 text-label focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          placeholder="확인 문구"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>닫기</Button>
          <Button variant="destructive" disabled={!matched || pending || confirmDisabled} onClick={onConfirm}>
            {pending ? '처리 중…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
