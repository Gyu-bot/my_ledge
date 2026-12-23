import type { ReactNode } from 'react'

/** 거래와 이어질 대상 한 쌍. 왼쪽은 거래, 가운데는 이어질 대상, 끝은 사람이 누를 단추다. */
export function LinkRow({ name, detail, children, actions, footer }: {
  name: string
  detail: ReactNode
  children: ReactNode
  actions: ReactNode
  footer?: ReactNode
}) {
  return (
    <div className="min-w-0 px-4 py-3 md:px-[18px]">
      <div className="grid items-center gap-x-5 gap-y-2.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_auto]">
        <div className="min-w-0">
          <h4 className="break-words text-label font-semibold">{name}</h4>
          <p className="tnum text-caption text-muted-foreground">{detail}</p>
        </div>
        <div className="grid min-w-0 gap-1.5">{children}</div>
        <div className="flex flex-wrap gap-2 lg:justify-end">{actions}</div>
      </div>
      {footer}
    </div>
  )
}
