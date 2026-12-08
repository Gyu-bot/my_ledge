import { writeErrorMessage } from '../analysis/text'
import { parseBulkRejections } from './bulkEditRejections'

export function BulkRejections({ error, transactionLabels }: {
  error: unknown
  transactionLabels?: ReadonlyMap<number, string>
}) {
  if (!error) return null
  const rejections = parseBulkRejections(error)
  return (
    <div role="alert" className="rounded-md border border-expense-border bg-expense-bg p-2.5 text-caption text-expense">
      {rejections.length === 0 ? writeErrorMessage(error) : (
        <>
          <p className="font-medium">일괄 저장이 거절되어 아무 거래도 바꾸지 않았습니다.</p>
          <ul className="mt-1 list-inside list-disc">
            {rejections.map(({ id, message }) => {
              const label = transactionLabels?.get(id)
              return <li key={id}>거래 #{id}{label ? ` · ${label}` : ''} — {message}</li>
            })}
          </ul>
        </>
      )}
    </div>
  )
}
