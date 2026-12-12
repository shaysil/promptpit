import { useEffect, useState, type ComponentType } from 'react'
import { once, prefetch, whenIdle } from '@/lib/deferred'
import { loadToasts, onToastsWanted, toastsWanted } from '@/lib/toast'
import { useDeferredModule } from '@/lib/useDeferred'

const loadToaster = once(() => import('@/components/ui/sonner'))

/**
 * Mounts the Toaster once the first toast is asked for (`@/lib/toast`). Sonner shows a toast made before the Toaster
 * mounted, so none is lost. When the page is idle the code is fetched, so the first toast does not wait for it. A load
 * that fails leaves no Toaster; the next toast asks again.
 */
export function ToasterHost() {
  const [wanted, setWanted] = useState(toastsWanted)
  const [tries, setTries] = useState(0)
  const { module, request } = useDeferredModule(loadToaster)
  useEffect(() => {
    const stop = onToastsWanted(() => {
      setWanted(true)
      setTries((n) => n + 1)
    })
    const idle = whenIdle(() => {
      prefetch(loadToasts)
      prefetch(loadToaster)
    })
    return () => {
      stop()
      idle()
    }
  }, [])
  useEffect(() => {
    if (wanted) request()
    // `tries` asks again after a failed load: each toast calls `want()`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, tries])
  const Toaster: ComponentType | undefined = module?.Toaster
  return Toaster ? <Toaster /> : null
}
