import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cn } from '../../lib/utils'

const variants = {
  default: 'bg-primary text-primary-foreground hover:opacity-90',
  outline: 'border border-ui-border bg-card hover:bg-bg-hover',
  secondary: 'bg-secondary text-secondary-foreground hover:opacity-90',
  ghost: 'hover:bg-secondary',
  destructive: 'bg-destructive text-destructive-foreground hover:opacity-90',
}
const sizes = { default: 'min-h-9 px-3.5 py-1.5', sm: 'min-h-8 px-2.5 py-1', icon: 'size-9' }

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  asChild?: boolean
  variant?: keyof typeof variants
  size?: keyof typeof sizes
}>(({ asChild, variant = 'default', size = 'default', className, type = 'button', ...props }, ref) => {
  const Component = asChild ? Slot : 'button'
  return <Component ref={ref} {...(!asChild && { type })} className={cn('inline-flex items-center justify-center gap-1.5 rounded-md text-label font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:border-ui-border disabled:bg-muted disabled:text-muted-foreground', variants[variant], sizes[size], className)} {...props} />
})
Button.displayName = 'Button'
