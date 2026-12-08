import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { InfoTooltip } from './info-tooltip'

export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('min-w-0 rounded-lg border border-ui-border bg-card text-card-foreground', className)} {...props} />
}
export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('space-y-1 px-4 pt-4', className)} {...props} />
}
export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-base font-semibold tracking-tight', className)} {...props} />
}
export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />
}
export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('min-w-0 p-4', className)} {...props} />
}
export function TitledCard({ title, description, summary, children, className }: { title: string; description?: ReactNode; summary?: ReactNode; children: ReactNode; className?: string }) {
  return <Card className={className}>
    <CardHeader>
      <div className="flex items-center gap-1"><CardTitle>{title}</CardTitle><InfoTooltip label={title} content={description} /></div>
      {summary != null && <CardDescription>{summary}</CardDescription>}
    </CardHeader>
    <CardContent>{children}</CardContent>
  </Card>
}
