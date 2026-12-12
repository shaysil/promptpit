import { useCallback, useEffect, useState } from 'react'

/**
 * Loads a module on request (SPEC §10.2): `request()` starts it, `module` is set when it has arrived. When the load
 * fails the request is dropped and `onError` runs, so the next `request()` tries again (`once` forgets a failure).
 * Unlike `React.lazy` a failure never throws into an error boundary, so one chunk that cannot load leaves the page alone.
 */
export function useDeferredModule<T>(load: () => Promise<T>, onError?: () => void) {
  const [wanted, setWanted] = useState(false)
  const [module, setModule] = useState<{ value: T }>()
  useEffect(() => {
    if (!wanted || module) return
    let live = true
    load().then(
      (value) => live && setModule({ value }),
      () => {
        if (!live) return
        setWanted(false)
        onError?.()
      },
    )
    return () => {
      live = false
    }
    // `onError` is read when the load fails, not a trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, module, load])
  const request = useCallback(() => setWanted(true), [])
  const cancel = useCallback(() => setWanted(false), [])
  return { module: module?.value, loading: wanted && !module, request, cancel }
}
