import { useEffect } from 'react'
import { usePendingSends } from '@/data'

/**
 * Closing or reloading the tab loses a message that is waiting to be sent (RC-spec §8): the browser asks first. Used once by the
 * signed-in shell, so it warns on every screen while any send is pending, not only in the thread that sent it.
 */
export function useWarnWhilePending() {
  const waiting = usePendingSends().length > 0
  useEffect(() => {
    if (!waiting) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      // Older browsers need a value to show the question.
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [waiting])
}
