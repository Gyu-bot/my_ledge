import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthGate } from '../../features/auth/AuthGate'
import { LogoutButton } from '../../features/auth/LogoutButton'
import { apiFetch } from '../../lib/apiClient'
import { setSessionStatus } from '../../lib/session'

const server = { authenticated: false, configured: true, loginStatus: 200, down: false }
const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>()

beforeEach(() => {
  Object.assign(server, { authenticated: false, configured: true, loginStatus: 200, down: false })
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (path) => {
    if (server.down) throw new TypeError('network')
    if (path.endsWith('/auth/login')) {
      if (server.loginStatus !== 200) return new Response('no', { status: server.loginStatus })
      server.authenticated = true
    }
    if (path.endsWith('/auth/logout')) server.authenticated = false
    if (path.endsWith('/transactions')) return new Response('no', { status: 401 })
    return Response.json({ authenticated: server.authenticated, password_configured: server.configured })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.unstubAllGlobals(); act(() => setSessionStatus('checking')) })

function renderGate() {
  const client = new QueryClient()
  render(<QueryClientProvider client={client}><AuthGate><p>내 자산</p><LogoutButton /></AuthGate></QueryClientProvider>)
  return client
}

describe('AuthGate', () => {
  it('비밀번호를 넣기 전에는 화면을 그리지 않고, 맞으면 보여 준다', async () => {
    renderGate()
    const input = await screen.findByLabelText('비밀번호')
    expect(screen.queryByText('내 자산')).not.toBeInTheDocument()
    expect(input).toHaveAttribute('type', 'password')
    expect(screen.getByRole('button', { name: '로그인' })).toBeDisabled()
    fireEvent.change(input, { target: { value: 'synthetic-password' } })
    fireEvent.click(screen.getByRole('button', { name: '로그인' }))
    expect(await screen.findByText('내 자산')).toBeInTheDocument()
    const login = fetchMock.mock.calls.find(([path]) => path.endsWith('/auth/login'))
    expect(login?.[1]?.body).toBe('{"password":"synthetic-password"}')
  })

  it.each([[401, '비밀번호가 맞지 않습니다.'], [429, /잠시 막았습니다/], [500, /연결하지 못했습니다/]])(
    '로그인 오류 %s을 말해 주고 다시 넣을 수 있다', async (status, text) => {
      server.loginStatus = status
      renderGate()
      fireEvent.change(await screen.findByLabelText('비밀번호'), { target: { value: 'wrong' } })
      fireEvent.click(screen.getByRole('button', { name: '로그인' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(text)
      expect(screen.getByLabelText('비밀번호')).toHaveValue('')
      expect(screen.queryByText('내 자산')).not.toBeInTheDocument()
    })

  it('로그아웃하면 로그인 화면으로 가고 받아 둔 자료를 지운다', async () => {
    server.authenticated = true
    const client = renderGate()
    await screen.findByText('내 자산')
    client.setQueryData(['transactions'], ['synthetic'])
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }))
    await screen.findByLabelText('비밀번호')
    await waitFor(() => expect(client.getQueryData(['transactions'])).toBeUndefined())
  })

  it('쓰는 중에 로그인이 풀리면 로그인 화면으로 간다', async () => {
    server.authenticated = true
    renderGate()
    await screen.findByText('내 자산')
    await act(async () => { await apiFetch('/transactions').catch(() => undefined) })
    expect(screen.getByLabelText('비밀번호')).toBeInTheDocument()
    expect(screen.queryByText('내 자산')).not.toBeInTheDocument()
  })

  it('비밀번호가 없는 서버와 끊긴 서버를 구분해 말하고 다시 확인할 수 있다', async () => {
    server.configured = false
    renderGate()
    expect(await screen.findByRole('alert')).toHaveTextContent('WEB_PASSWORD_HASH')
    server.down = true
    fireEvent.click(screen.getByRole('button', { name: '다시 확인' }))
    expect(await screen.findByText('서버에 연결하지 못했습니다.')).toBeInTheDocument()
    Object.assign(server, { down: false, configured: true })
    fireEvent.click(screen.getByRole('button', { name: '다시 확인' }))
    expect(await screen.findByLabelText('비밀번호')).toBeInTheDocument()
  })
})
