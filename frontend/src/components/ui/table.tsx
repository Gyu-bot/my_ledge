import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '../../lib/utils'

export function Table({ className, ...props }: ComponentPropsWithoutRef<'table'>) {
  return <table className={cn('w-full table-fixed border-collapse text-left text-caption tabular-nums sm:text-label', className)} {...props} />
}
export function TableCaption({ className, ...props }: ComponentPropsWithoutRef<'caption'>) {
  return <caption className={cn('sr-only', className)} {...props} />
}
export function TableHeader(props: ComponentPropsWithoutRef<'thead'>) { return <thead {...props} /> }
export function TableBody(props: ComponentPropsWithoutRef<'tbody'>) { return <tbody {...props} /> }
export function TableRow({ className, ...props }: ComponentPropsWithoutRef<'tr'>) {
  return <tr className={cn('border-b border-ui-border last:has-td:border-0', className)} {...props} />
}
export function TableHead({ className, ...props }: ComponentPropsWithoutRef<'th'>) {
  return <th scope="col" className={cn('break-words px-1 py-2 align-bottom text-caption font-medium text-muted-foreground sm:px-2', className)} {...props} />
}
export function TableCell({ className, ...props }: ComponentPropsWithoutRef<'td'>) {
  return <td className={cn('break-words px-1 py-2 align-middle sm:px-2', className)} {...props} />
}
