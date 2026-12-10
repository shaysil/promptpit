import { useRef, useState, type FormEvent } from 'react'
import { authErrorKey, type AuthErrorKey } from './auth-error'

/**
 * One request per submit: a second submit while one is running is ignored. `check` returns a message for input that
 * is not worth sending. On success the form stays disabled, because the page is about to change.
 */
export function useSubmit(check: () => AuthErrorKey | undefined, send: () => Promise<unknown>) {
  const running = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorKey>()

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (running.current) return
    const problem = check()
    setError(problem)
    if (problem) return
    running.current = true
    setPending(true)
    try {
      await send()
    } catch (failure) {
      running.current = false
      setPending(false)
      setError(authErrorKey(failure))
    }
  }

  return { onSubmit, pending, error, clear: () => setError(undefined) }
}
