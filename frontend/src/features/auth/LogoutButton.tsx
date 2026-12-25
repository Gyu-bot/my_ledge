import { useState } from 'react'
import { authApi } from '../../api/auth'
import { Button } from '../../components/ui/button'
import { toast } from '../../ds/toastStore'
import { setSessionStatus } from '../../lib/session'

export function LogoutButton() {
  const [pending, setPending] = useState(false)

  async function logout() {
    setPending(true)
    try {
      await authApi.logout()
      setSessionStatus('signed-out')
    } catch {
      toast.error('로그아웃하지 못했습니다. 다시 해 주세요.')
      setPending(false)
    }
  }

  return <Button variant="outline" size="sm" disabled={pending} onClick={() => void logout()}>로그아웃</Button>
}
