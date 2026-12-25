import { useState, type FormEvent } from 'react'
import { authApi } from '../../api/auth'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { setSessionStatus } from '../../lib/session'

function failureText(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (message.startsWith('401')) return '비밀번호가 맞지 않습니다.'
  if (message.startsWith('429')) return '여러 번 틀려 잠시 막았습니다. 5분 뒤에 다시 해 주세요.'
  if (message.startsWith('503')) return '로그인 비밀번호가 아직 없습니다. 서버 설정을 확인해 주세요.'
  return '서버에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요.'
}

export function LoginForm() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!password || pending) return
    setPending(true)
    setError(null)
    try {
      await authApi.login(password)
      setSessionStatus('signed-in')
    } catch (failure) {
      setPassword('')
      setError(failureText(failure))
      setPending(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-3">
      {/* 비밀번호 관리자가 저장할 때 쓰는 이름. 사용자는 한 명이라 화면에는 보이지 않는다. */}
      <input type="text" name="username" autoComplete="username" value="my-ledge" readOnly hidden />
      <label className="block space-y-1.5">
        <span className="text-label text-muted-foreground">비밀번호</span>
        <Input type="password" name="password" autoComplete="current-password" autoFocus value={password}
          aria-invalid={error !== null} aria-describedby={error ? 'login-error' : undefined}
          onChange={(event) => setPassword(event.target.value)} />
      </label>
      {error && <p id="login-error" role="alert" className="text-label text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={!password || pending}>{pending ? '확인 중' : '로그인'}</Button>
    </form>
  )
}
