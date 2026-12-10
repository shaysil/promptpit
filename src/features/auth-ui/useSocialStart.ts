import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { SocialProvider } from '@/data'
import { authErrorKey, type AuthErrorKey } from './auth-error'
import { socialErrorKey } from './social-error'

/**
 * Leaving for a provider: one start per visit, then the browser goes to the URL it gave. `check` returns a message for
 * input that is not worth sending. `error` begins as what the address says the last try came back with.
 */
export function useSocialStart(
  check: () => AuthErrorKey | undefined,
  start: (provider: SocialProvider) => Promise<string>,
) {
  const [params] = useSearchParams()
  const running = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorKey | undefined>(() => {
    const code = params.get('error')
    return code ? socialErrorKey(code) : undefined
  })

  // Back from the provider's page can restore this one as it was left, buttons held. `persisted` says that happened:
  // `pageshow` also ends a first load, which a press can come before.
  useEffect(() => {
    const release = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      running.current = false
      setPending(false)
    }
    window.addEventListener('pageshow', release)
    return () => window.removeEventListener('pageshow', release)
  }, [])

  const pick = async (provider: SocialProvider) => {
    if (running.current) return
    const problem = check()
    setError(problem)
    if (problem) return
    running.current = true
    setPending(true)
    try {
      window.location.assign(await start(provider))
    } catch (failure) {
      running.current = false
      setPending(false)
      setError(authErrorKey(failure))
    }
  }

  return { pick, pending, error, clear: () => setError(undefined) }
}
