import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { cn } from '../../lib/utils'

/** Compact shadcn card for workbench forms, status views and list controls. */
export function WorkbenchCard({ title, meta, action, children, className, bodyClassName }: {
  title?: ReactNode
  meta?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <Card className={className}>
      {(title || action) && (
        <CardHeader className="flex flex-wrap items-start justify-between gap-2 space-y-0">
          <div className="min-w-0">
            {title && <CardTitle>{title}</CardTitle>}
            {meta && <div className="mt-1 text-caption text-muted-foreground">{meta}</div>}
          </div>
          {action && <div className="flex min-w-0 flex-wrap items-center gap-2">{action}</div>}
        </CardHeader>
      )}
      <CardContent className={cn(bodyClassName === 'p-0' && 'p-0 pt-3', bodyClassName !== 'p-0' && bodyClassName)}>{children}</CardContent>
    </Card>
  )
}
