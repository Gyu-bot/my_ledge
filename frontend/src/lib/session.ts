/** 브라우저 로그인 상태. 비밀값은 여기에 없다. 로그인 쿠키는 HttpOnly라 화면 코드가 읽지 못한다. */
export type SessionStatus = 'checking' | 'signed-in' | 'signed-out' | 'unconfigured' | 'unreachable'

let status: SessionStatus = 'checking'
const listeners = new Set<() => void>()

export function getSessionStatus(): SessionStatus {
  return status
}

export function setSessionStatus(next: SessionStatus): void {
  if (status === next) return
  status = next
  for (const listener of listeners) listener()
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
