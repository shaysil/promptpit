import { useEffect, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useSession } from '@/data'
import { safeNext, withNext } from './safe-next'
import { clearSigningOut, isSigningOut } from './sign-out-intent'
import { SessionError, ShellSkeleton } from './states'

/** The guard for every signed-in screen (SPEC §6.1, §6.2). It reacts when the session turns null mid-use. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { data, status, refetch } = useSession()
  const location = useLocation()
  const signedIn = Boolean(data)
  useEffect(() => {
    if (signedIn) clearSigningOut()
  }, [signedIn])

  // Offline the session is unknown, not gone: the shell stays, and so does whatever is being typed (§6.13).
  if (status === 'offline') return children
  if (status === 'error') return <SessionError onRetry={refetch} />
  if (data === undefined) return <ShellSkeleton />

  const here = location.pathname + location.search
  if (data === null) return <Navigate replace to={isSigningOut() ? '/welcome' : withNext('/welcome', here)} />

  const onboarding = location.pathname.replace(/\/+$/, '') === '/onboarding'
  if (!data.onboarded && !onboarding) return <Navigate replace to={withNext('/onboarding', here)} />
  if (data.onboarded && onboarding) {
    return <Navigate replace to={safeNext(new URLSearchParams(location.search).get('next'))} />
  }
  return children
}
