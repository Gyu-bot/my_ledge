import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { InfoTooltip } from '../../components/ui/info-tooltip'

export function NetWorthCard({ title, meta, summary, action, children, className }: { title: string; meta?: ReactNode; summary?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div className="flex items-center gap-1"><CardTitle>{title}</CardTitle><InfoTooltip label={title} content={meta} /></div>
          {action}
        </div>
        {summary != null && <p className="text-caption text-muted-foreground">{summary}</p>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
