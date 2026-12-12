import { useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger,
} from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { formatSignedWon } from '../../ds/format'
import { useReviewInstallmentCompletion } from '../../hooks/useTransactions'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import type { InstallmentCompletionReviewRequest, InstallmentTransactionMappingItem } from '../../types/transaction'
import { writeErrorMessage } from '../analysis/text'

export function InstallmentCompletionButton({ request, subject, rows, disabled, onReviewed }: {
  request: InstallmentCompletionReviewRequest
  subject?: string
  rows?: readonly InstallmentTransactionMappingItem[]
  disabled?: boolean
  onReviewed?: () => void
}) {
  const hasWrite = useWriteAccess()
  const review = useReviewInstallmentCompletion()
  const [open, setOpen] = useState(false)
  const restore = request.action === 'restore'
  const count = request.transaction_ids.length
  const blocked = disabled || !hasWrite || review.isPending || !count || count > 200 || (rows && rows.length !== count)
  const title = restore ? '등록 생략 취소' : '이미 종료 · 등록 생략'

  async function submit() {
    if (blocked) return
    try {
      const { updated } = await review.mutateAsync(request)
      toast.success(restore ? `${updated}건의 등록 생략을 취소했습니다` : `종료된 할부 ${updated}건의 등록을 생략했습니다`)
      onReviewed?.()
    } catch (error) {
      const stale = error instanceof Error && /^(404|409|422):/.test(error.message)
      toast.error(`${title} 실패`, {
        description: stale ? '처리할 거래가 달라졌습니다. 목록을 확인하고 다시 선택해 주세요.' : writeErrorMessage(error),
      })
      if (stale) onReviewed?.()
    } finally {
      setOpen(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!review.isPending) setOpen(next) }}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={blocked}>{title}</Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[90dvh] overflow-y-auto">
        <AlertDialogTitle className="font-semibold">{title}</AlertDialogTitle>
        <AlertDialogDescription className="text-sm text-muted-foreground">
          {subject && <span className="mb-2 block font-medium text-foreground">{subject}</span>}
          {restore
            ? `선택한 거래 ${count}건의 등록 생략을 취소합니다. 조건에 맞는 거래는 미확인 목록이나 할부 후보에 다시 표시됩니다.`
            : `${subject ? '이 후보의 관측 거래' : '선택한 거래'} ${count}건만 종료된 할부로 확인합니다. 거래 기록은 유지하고 계획과 회차를 만들지 않습니다. 미확인 목록과 할부 후보에서 제외되며 ‘등록 생략’ 탭에서 복원할 수 있습니다.`}
        </AlertDialogDescription>
        {rows && (
          <ul aria-label="선택한 거래" className="max-h-[35vh] divide-y divide-border-subtle overflow-y-auto text-caption">
            {rows.map((item) => (
              <li key={item.transaction_id} className="flex gap-2 py-1.5">
                <span>{item.date}</span>
                <span className="min-w-0 flex-1 break-all">{item.merchant} · {item.payment_method ?? '결제수단 미상'}</span>
                <span className="tnum">{formatSignedWon(item.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <AlertDialogCancel asChild><Button variant="outline" disabled={review.isPending}>취소</Button></AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button disabled={blocked} onClick={(event) => { event.preventDefault(); void submit() }}>
              {review.isPending ? '처리 중…' : `${count}건 ${restore ? '복원' : '등록 생략'}`}
            </Button>
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
