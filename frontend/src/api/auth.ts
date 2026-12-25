import { apiFetch } from '../lib/apiClient'

export interface SessionResponse {
  authenticated: boolean
  password_configured: boolean
}

export const authApi = {
  session: () => apiFetch<SessionResponse>('/auth/session'),
  login: (password: string) => apiFetch<SessionResponse>('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  }),
  logout: () => apiFetch<SessionResponse>('/auth/logout', { method: 'POST' }),
}
