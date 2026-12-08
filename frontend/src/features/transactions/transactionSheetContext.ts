import { createContext, useContext, useState } from 'react'

export interface TransactionSheetRequest {
  id: number
  allowDelete?: boolean
  trigger?: HTMLElement
  onClose?: () => void
}

export const TransactionSheetContext = createContext<((request: TransactionSheetRequest) => void) | null>(null)

/** Isolated consumers (including stories/tests) can still render their own fallback. */
export function useTransactionSheet() {
  const host = useContext(TransactionSheetContext)
  const [fallback, setFallback] = useState<TransactionSheetRequest | null>(null)
  return { open: host ?? setFallback, hosted: host !== null, fallback, clearFallback: () => setFallback(null) }
}
