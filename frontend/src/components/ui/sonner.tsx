import { useEffect } from 'react'
import { Toaster as Sonner, toast } from 'sonner'
import { getToasts, subscribeToasts } from '../../ds/toastStore'

let lastForwardedId = 0

export function Toaster() {
  useEffect(() => {
    const forward = () => {
      for (const item of getToasts()) {
        if (item.id <= lastForwardedId) continue
        lastForwardedId = item.id
        toast[item.variant](item.title, { description: item.description, action: item.action, duration: item.action ? 8000 : 5000 })
      }
    }
    forward()
    const unsubscribe = subscribeToasts(forward)
    return () => { unsubscribe() }
  }, [])
  return <Sonner position="top-right" closeButton toastOptions={{ style: { background: 'var(--popover)', color: 'var(--popover-foreground)', borderColor: 'var(--border)' } }} />
}
