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
import { Gap } from '../../ds/layout'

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
  const title = restore ? '되돌리기' : '이미 끝남'

  async function submit() {
    if (blocked) return
    try {
      const { updated } = await review.mutateAsync(request)
      toast.success(restore ? `${updated}건을 되돌렸습니다` : `끝난 할부 ${updated}건을 등록하지 않기로 했습니다`)
      onReviewed?.()
    } catch (error) {
      const stale = error instanceof Error && /^(404|409|422):/.test(error.message)
      toast.error('처리하지 못했습니다', {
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
            ? `고른 거래 ${count}건을 되돌립니다. 조건에 맞는 거래는 확인할 거래나 미확인 목록에 다시 나옵니다.`
            : `${subject ? '이어진 거래' : '고른 거래'} ${count}건만 끝난 할부로 표시합니다. 거래 기록은 그대로 두고 계획과 회차를 만들지 않습니다. 확인할 거래에서 빠지며 ‘등록하지 않은 할부’에서 되돌릴 수 있습니다.`}
        </AlertDialogDescription>
        {rows && (
          <ul aria-label="선택한 거래" className="max-h-[35vh] divide-y divide-border-subtle overflow-y-auto text-caption">
            {rows.map((item) => (
              <li key={item.transaction_id} className="flex gap-2 py-1.5">
                <span>{item.date}</span>
                <span className="min-w-0 flex-1 break-all">{item.merchant}<Gap />{item.payment_method ?? '결제수단 미상'}</span>
                <span className="tnum">{formatSignedWon(item.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <AlertDialogCancel asChild><Button variant="outline" disabled={review.isPending}>취소</Button></AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button disabled={blocked} onClick={(event) => { event.preventDefault(); void submit() }}>
              {review.isPending ? '처리 중…' : `${count}건 ${restore ? '되돌리기' : '등록하지 않기'}`}
            </Button>
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
