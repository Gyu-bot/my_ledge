import { getSessionStatus, setSessionStatus } from './session'

interface RuntimeConfig {
  apiBaseUrl?: string
}

function getApiBase(): string {
  const runtimeConfig = (window as Window & {
    __MY_LEDGE_RUNTIME_CONFIG__?: RuntimeConfig
  }).__MY_LEDGE_RUNTIME_CONFIG__
  return runtimeConfig?.apiBaseUrl ?? '/api/v1'
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers)
  // 로그인 쿠키로 하는 쓰기에는 서버가 이 머리글을 요구한다(다른 사이트가 대신 보내는 요청 차단).
  headers.set('X-My-Ledge-Client', 'web')

  const res = await fetch(`${getApiBase()}${path}`, { ...options, headers })
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText)
    if (res.status === 401) setSessionStatus('signed-out')
    throw new Error(`${res.status}: ${text}`)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export function hasWriteAccess(): boolean {
  return getSessionStatus() === 'signed-in'
}
