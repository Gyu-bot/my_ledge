import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { InfoTooltip } from '../../components/ui/info-tooltip'
import { cn } from '../../lib/utils'

/** Compact shadcn card for workbench forms, status views and list controls. */
export function WorkbenchCard({ title, meta, summary, action, children, className, bodyClassName }: {
  title?: ReactNode
  meta?: ReactNode
  summary?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <Card className={className}>
      {(title || meta || summary != null || action) && (
        <CardHeader className="flex flex-wrap items-start justify-between gap-2 space-y-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              {title && <CardTitle>{title}</CardTitle>}
              <InfoTooltip label={typeof title === 'string' ? title : '섹션'} content={meta} />
            </div>
            {summary != null && <div className="mt-1 text-caption text-muted-foreground">{summary}</div>}
          </div>
          {action && <div className="flex min-w-0 flex-wrap items-center gap-2">{action}</div>}
        </CardHeader>
      )}
      <CardContent className={cn(bodyClassName === 'p-0' && 'p-0 pt-3', bodyClassName !== 'p-0' && bodyClassName)}>{children}</CardContent>
    </Card>
  )
}
