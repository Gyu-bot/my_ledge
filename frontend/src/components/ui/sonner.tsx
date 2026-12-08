import { useEffect } from 'react'
import { Toaster as Sonner, toast } from 'sonner'
import { getToasts, subscribeToasts } from '../../ds/toastStore'

export function Toaster() {
  useEffect(() => {
    let lastId = 0
    const forward = () => {
      for (const item of getToasts()) {
        if (item.id <= lastId) continue
        lastId = item.id
        toast[item.variant](item.title, { description: item.description, action: item.action, duration: item.action ? 8000 : 5000 })
      }
    }
    forward()
    const unsubscribe = subscribeToasts(forward)
    return () => { unsubscribe() }
  }, [])
  return <Sonner position="top-right" closeButton toastOptions={{ style: { background: 'var(--popover)', color: 'var(--popover-foreground)', borderColor: 'var(--border)' } }} />
}
