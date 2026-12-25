import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch, hasWriteAccess } from '../../lib/apiClient'
import { setSessionStatus } from '../../lib/session'

type RuntimeWindow = Window & { __MY_LEDGE_RUNTIME_CONFIG__?: Record<string, string> }

describe('apiClient', () => {
  beforeEach(() => setSessionStatus('signed-in'))
  afterEach(() => {
    setSessionStatus('checking')
    vi.unstubAllGlobals()
    delete (window as RuntimeWindow).__MY_LEDGE_RUNTIME_CONFIG__
  })

  it('실행 설정의 주소를 쓰고, 옛 설정에 키가 남아 있어도 보내지 않는다', async () => {
    ;(window as RuntimeWindow).__MY_LEDGE_RUNTIME_CONFIG__ = { apiKey: 'leftover-key', apiBaseUrl: '/runtime-api' }
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    await apiFetch('/health')
    expect(fetchMock.mock.calls[0][0]).toBe('/runtime-api/health')
    const headers = fetchMock.mock.calls[0][1].headers as Headers
    expect(headers.get('X-API-Key')).toBeNull()
    expect(headers.get('X-My-Ledge-Client')).toBe('web')
  })

  it('401이면 로그인이 풀린 상태로 바꾸고, 다른 오류에서는 그대로 둔다', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('down', { status: 503 }))
      .mockResolvedValueOnce(new Response('no', { status: 401 })))
    await expect(apiFetch('/transactions')).rejects.toThrow('503: down')
    expect(hasWriteAccess()).toBe(true)
    await expect(apiFetch('/transactions')).rejects.toThrow('401: no')
    expect(hasWriteAccess()).toBe(false)
  })
})
