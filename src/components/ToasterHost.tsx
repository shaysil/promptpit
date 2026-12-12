import { Suspense, lazy, useEffect, useState } from 'react'
import { whenIdle } from '@/lib/deferred'
import { loadToasts, onToastsWanted, toastsWanted } from '@/lib/toast'

const Toaster = lazy(() => import('@/components/ui/sonner').then((m) => ({ default: m.Toaster })))

/**
 * Mounts the Toaster once the first toast is asked for (`@/lib/toast`). Sonner shows a toast made before the Toaster
 * mounted, so none is lost. When the page is idle the code is fetched, so the first toast does not wait for it.
 */
export function ToasterHost() {
  const [mounted, setMounted] = useState(toastsWanted)
  useEffect(() => {
    const stop = onToastsWanted(() => setMounted(true))
    const idle = whenIdle(() => void loadToasts())
    return () => {
      stop()
      idle()
    }
  }, [])
  return mounted ? (
    <Suspense fallback={null}>
      <Toaster />
    </Suspense>
  ) : null
}
