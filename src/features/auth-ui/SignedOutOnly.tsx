import { useEffect, useState } from 'react'
import { Navigate, Outlet, useSearchParams } from 'react-router'
import { useData, useSession, useSocialProviders } from '@/data'
import { safeNext, withNext } from './safe-next'
import { clearSigningOut } from './sign-out-intent'
import { FormSkeleton } from './states'

/**
 * /welcome and /welcome/create. A signed-in visitor goes on to `next` (or to onboarding first); this is also what
 * moves the page on after a successful sign-in or sign-up.
 *
 * A provider callback that no longer knows where it started comes here with `?error=`, also for someone signed in
 * (connecting from Settings): they go to Settings, whose connected sign-ins card shows the message.
 */
export function SignedOutOnly() {
  const { data, status } = useSession()
  const [params] = useSearchParams()
  // Asked for alongside the session, so the screens usually have the provider list by the time they show.
  useSocialProviders()
  // Whether the screen was opened by someone already signed in: the first answer about the session says. Signing in
  // here (which the session announces, even if it could not be read before) is not that.
  const { session } = useData()
  const [arrivedSignedIn, setArrivedSignedIn] = useState<boolean>()
  if (arrivedSignedIn === undefined && data !== undefined) setArrivedSignedIn(data !== null)
  useEffect(() => session.subscribe(() => setArrivedSignedIn((known) => known ?? false)), [session])
  const signedOut = data === null
  useEffect(() => {
    if (signedOut) clearSigningOut()
  }, [signedOut])

  if (data) {
    const error = arrivedSignedIn ? params.get('error') : null
    // Settings only ever turns the code into one of its own messages (social-error.ts).
    const next = error ? `/settings?error=${encodeURIComponent(error)}` : safeNext(params.get('next'))
    return <Navigate replace to={data.onboarded ? next : withNext('/onboarding', next)} />
  }
  return status === 'loading' ? <FormSkeleton /> : <Outlet />
}
