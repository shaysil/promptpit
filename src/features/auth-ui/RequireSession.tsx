import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { idleSignedOut, useSession, wasSignedIn } from '@/data'
import { safeNext, withNext } from './safe-next'
import { clearSigningOut, isSigningOut } from './sign-out-intent'
import { LoadingScreen } from './LoadingScreen'
import { OfflineNotice, SessionError } from './states'

/**
 * The router's start-up fallback, while the first page's code loads (MASCOT.md §5): that is app start too, so the
 * loading screen shows, and the session is read meanwhile instead of after the code arrives. The guard's own loading
 * screen then takes over without a gap (LoadingScreen keeps the count).
 */
export function StartingUp() {
  useSession()
  return <LoadingScreen />
}

/**
 * The guard for every signed-in screen (SPEC §6.1, §6.2). It reacts when the session turns null mid-use. `whileLoading`
 * renders next to the loading screen, for work that should start with the session read (the first feed page).
 */
export function RequireSession({ children, whileLoading }: { children: ReactNode; whileLoading?: ReactNode }) {
  const { data, status, refetch } = useSession()
  const location = useLocation()
  const signedIn = Boolean(data)
  // The last answer about who is signed in; useSession holds none while offline.
  const [known, setKnown] = useState(data)
  if (data !== undefined && data !== known) setKnown(data)
  useEffect(() => {
    if (signedIn) clearSigningOut()
  }, [signedIn])

  // Offline the session is unknown, not gone: for someone who was in, the shell stays, and so does whatever is being
  // typed (§6.13); so it does after a reload for the member who last used this device (`wasSignedIn`, a flag only).
  // Nobody else gets the app without a session answer.
  const wasIn = known === undefined ? wasSignedIn() : Boolean(known?.onboarded)
  if (status === 'offline') return wasIn ? children : <OfflineNotice />
  if (status === 'error') return <SessionError onRetry={refetch} />
  if (data === undefined) {
    return (
      <>
        {whileLoading}
        <LoadingScreen />
      </>
    )
  }

  const here = location.pathname + location.search
  if (data === null) return <Navigate replace to={isSigningOut() || idleSignedOut() ? '/welcome' : withNext('/welcome', here)} />

  const onboarding = location.pathname.replace(/\/+$/, '') === '/onboarding'
  if (!data.onboarded && !onboarding) return <Navigate replace to={withNext('/onboarding', here)} />
  if (data.onboarded && onboarding) {
    return <Navigate replace to={safeNext(new URLSearchParams(location.search).get('next'))} />
  }
  return children
}
