import { useSyncExternalStore } from 'react'
import { hasWriteAccess } from '../lib/apiClient'
import { subscribeSession } from '../lib/session'

export function useWriteAccess(): boolean {
  return useSyncExternalStore(subscribeSession, hasWriteAccess)
}
