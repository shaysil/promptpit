import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useData } from '@/data'
import { authErrorKey } from '@/features/auth-ui/auth-error'
import { clearSigningOut, markSigningOut } from '@/features/auth-ui/sign-out-intent'

/**
 * Ends the session on this device (SPEC §6.2). The route guard then shows /welcome. While `pending`, whatever offers
 * the action must refuse a second press; a failure is reported and the action is free again.
 */
export function useSignOut() {
  const { t } = useTranslation()
  const { session } = useData()
  const [pending, setPending] = useState(false)
  const signOut = async () => {
    setPending(true)
    markSigningOut()
    try {
      await session.signOut()
    } catch (error) {
      clearSigningOut()
      setPending(false)
      toast.error(t(authErrorKey(error)))
    }
  }
  return { signOut, pending }
}
