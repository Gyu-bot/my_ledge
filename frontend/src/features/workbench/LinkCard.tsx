import type { ReactNode } from 'react'
import { Link2, ReceiptText, type LucideIcon } from 'lucide-react'
import { IconCircle, Panel } from '../../ds/layout'

/** 거래 ⟷ 약정 한 쌍. 왼쪽은 거래, 오른쪽은 이어질 대상, 끝은 사람이 누를 단추다. */
export function LinkCard({ kind = '거래', name, detail, icon, children, actions, footer }: {
  kind?: string
  name: string
  detail: ReactNode
  /** 이어질 대상의 아이콘 */
  icon: LucideIcon
  children: ReactNode
  actions: ReactNode
  footer?: ReactNode
}) {
  return (
    <Panel className="p-4 md:p-5">
      <div className="grid items-center gap-x-5 gap-y-3.5 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.35fr)_auto]">
        <div className="flex min-w-0 items-center gap-3">
          <IconCircle icon={ReceiptText} />
          <div className="min-w-0">
            <p className="text-caption text-muted-foreground">{kind}</p>
            <h4 className="break-words text-label font-semibold">{name}</h4>
            <p className="tnum text-caption text-muted-foreground">{detail}</p>
          </div>
        </div>
        <span aria-hidden="true" className="hidden size-8 place-items-center rounded-full bg-accent-bg text-accent lg:grid"><Link2 className="size-4" /></span>
        <div className="flex min-w-0 items-start gap-3">
          <IconCircle icon={icon} />
          <div className="grid min-w-0 flex-1 gap-2">{children}</div>
        </div>
        <div className="flex flex-wrap gap-2 lg:justify-end">{actions}</div>
      </div>
      {footer}
    </Panel>
  )
}
