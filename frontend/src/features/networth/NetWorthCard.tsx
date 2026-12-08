import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'

export function NetWorthCard({ title, meta, action, children }: { title: string; meta?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <CardTitle>{title}</CardTitle>
          {action}
        </div>
        {meta ? <p className="text-caption text-muted-foreground">{meta}</p> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
