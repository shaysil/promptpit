import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { useData } from '@/data'
import { authErrorKey } from '@/features/auth-ui/auth-error'
import { clearSigningOut, markSigningOut } from '@/features/auth-ui/sign-out-intent'

// One sign-out at a time for the whole app: Settings' button and the Profile menu are separate users of this hook, and
// a press on one while the other's request is out must not send a second.
let inFlight = false
const listeners = new Set<() => void>()
const setInFlight = (value: boolean) => {
  inFlight = value
  for (const listener of [...listeners]) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * Ends the session on this device (SPEC §6.2). The route guard then shows /welcome. While `pending` (for every user of
 * this hook), whatever offers the action must refuse a second press; a failure is reported and the action is free again.
 */
export function useSignOut() {
  const { t } = useTranslation()
  const { session } = useData()
  const pending = useSyncExternalStore(subscribe, () => inFlight)
  const signOut = async () => {
    if (inFlight) return
    setInFlight(true)
    markSigningOut()
    try {
      await session.signOut()
    } catch (error) {
      clearSigningOut()
      toast.error(t(authErrorKey(error)))
    } finally {
      // A later sign-in in the same page load can sign out again.
      setInFlight(false)
    }
  }
  return { signOut, pending }
}
