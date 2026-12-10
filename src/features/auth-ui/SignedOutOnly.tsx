import { useEffect } from 'react'
import { Navigate, Outlet, useSearchParams } from 'react-router'
import { useSession, useSocialProviders } from '@/data'
import { safeNext, withNext } from './safe-next'
import { clearSigningOut } from './sign-out-intent'
import { FormSkeleton } from './states'

/**
 * /welcome and /welcome/create. A signed-in visitor goes on to `next` (or to onboarding first); this is also what
 * moves the page on after a successful sign-in or sign-up.
 */
export function SignedOutOnly() {
  const { data, status } = useSession()
  const [params] = useSearchParams()
  // Asked for alongside the session, so the screens usually have the provider list by the time they show.
  useSocialProviders()
  const signedOut = data === null
  useEffect(() => {
    if (signedOut) clearSigningOut()
  }, [signedOut])

  if (data) {
    const next = safeNext(params.get('next'))
    return <Navigate replace to={data.onboarded ? next : withNext('/onboarding', next)} />
  }
  return status === 'loading' ? <FormSkeleton /> : <Outlet />
}
