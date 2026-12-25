import { afterEach, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useWriteAccess } from '../../hooks/useWriteAccess'
import { setSessionStatus } from '../../lib/session'

afterEach(() => setSessionStatus('checking'))

it('로그인한 동안에만 고칠 수 있다', () => {
  const { result } = renderHook(() => useWriteAccess())
  expect(result.current).toBe(false)
  act(() => setSessionStatus('signed-in'))
  expect(result.current).toBe(true)
  act(() => setSessionStatus('signed-out'))
  expect(result.current).toBe(false)
})
