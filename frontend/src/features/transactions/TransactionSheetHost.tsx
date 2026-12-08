import { useCallback, useState, type ReactNode } from 'react'
import { TransactionEditor } from './TransactionEditor'
import { TransactionSheetContext, type TransactionSheetRequest } from './transactionSheetContext'

export function TransactionSheetProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<TransactionSheetRequest | null>(null)
  const open = useCallback((next: TransactionSheetRequest) => {
    const active = document.activeElement
    setRequest({ ...next, trigger: next.trigger ?? (active instanceof HTMLElement ? active : undefined) })
  }, [])

  return (
    <TransactionSheetContext.Provider value={open}>
      {children}
      {request && (
        <TransactionEditor
          key={request.id}
          transactionId={request.id}
          allowDelete={request.allowDelete ?? true}
          trigger={request.trigger}
          onClose={() => {
            setRequest((current) => current === request ? null : current)
            request.onClose?.()
          }}
        />
      )}
    </TransactionSheetContext.Provider>
  )
}
