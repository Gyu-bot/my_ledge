import { useSearchParams } from 'react-router-dom'

/** 보기 방식을 주소에 둔다. 기본값은 주소에 적지 않고, 모르는 값은 기본값으로 본다. */
export function useViewParam<T extends string>(key: string, values: readonly T[], fallback: T): [T, (next: T) => void] {
  const [params, setParams] = useSearchParams()
  const current = values.find((value) => value === params.get(key)) ?? fallback
  const set = (next: T) => setParams((previous) => {
    const query = new URLSearchParams(previous)
    if (next === fallback) query.delete(key)
    else query.set(key, next)
    return query
  }, { replace: true })
  return [current, set]
}
