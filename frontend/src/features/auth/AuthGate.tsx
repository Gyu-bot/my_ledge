import { useCallback, useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { authApi } from '../../api/auth'
import { Button } from '../../components/ui/button'
import { getSessionStatus, setSessionStatus, subscribeSession } from '../../lib/session'
import { readTheme } from '../../shell/theme'
import { AuthFrame } from './AuthFrame'
import { LoginForm } from './LoginForm'

/** 로그인을 확인한 뒤에만 화면을 그린다. 로그인이 풀리면 받아 둔 금융 자료도 지운다. */
export function AuthGate({ children }: { children: ReactNode }) {
  const status = useSyncExternalStore(subscribeSession, getSessionStatus)
  const queryClient = useQueryClient()

  const check = useCallback(async () => {
    setSessionStatus('checking')
    try {
      const session = await authApi.session()
      if (session.authenticated) setSessionStatus('signed-in')
      else setSessionStatus(session.password_configured ? 'signed-out' : 'unconfigured')
    } catch {
      setSessionStatus('unreachable')
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = readTheme()
    void check()
  }, [check])

  useEffect(() => {
    if (status === 'signed-out') queryClient.clear()
  }, [status, queryClient])

  if (status === 'signed-in') return <>{children}</>
  if (status === 'checking') return <p role="status" className="sr-only">로그인 확인 중</p>
  if (status === 'signed-out') return <AuthFrame><LoginForm /></AuthFrame>
  return (
    <AuthFrame>
      <p role="alert" className="text-body text-muted-foreground">
        {status === 'unconfigured'
          ? '로그인 비밀번호가 아직 없습니다. 서버의 WEB_PASSWORD_HASH를 설정해 주세요.'
          : '서버에 연결하지 못했습니다.'}
      </p>
      <Button className="w-full" onClick={() => void check()}>다시 확인</Button>
    </AuthFrame>
  )
}
