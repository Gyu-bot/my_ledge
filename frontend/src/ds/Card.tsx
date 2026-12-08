import type { ReactNode } from 'react'
import { InfoTooltip } from '../components/ui/info-tooltip'
import { cn } from '../lib/utils'

interface CardProps {
  title?: ReactNode
  meta?: ReactNode
  summary?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}

export function Card({ title, meta, summary, action, children, className, bodyClassName }: CardProps) {
  return (
    <section className={cn('min-w-0 rounded-lg border border-ui-border bg-bg-surface', className)}>
      {(title || meta || summary != null || action) && (
        <header className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              {title && <h2 className="text-base font-semibold text-foreground">{title}</h2>}
              <InfoTooltip label={typeof title === 'string' ? title : '섹션'} content={meta} />
            </div>
            {summary != null && <div className="mt-0.5 text-caption text-text-muted">{summary}</div>}
          </div>
          {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
        </header>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  )
}
