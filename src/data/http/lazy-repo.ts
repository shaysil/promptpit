// A repository whose code loads at its first call (SPEC §10.2). The market, the admin tools and the image upload are not needed
// to show the first feed page, so their code stays out of the entry chunk: the app holds this stand-in, and the first call loads
// the real repository (the provider also fetches the chunk when the browser is idle). Every listed method returns a promise.
// chat-lazy.ts does the same for the chat, which also has members that answer before the load.
import { onlineManager } from '@tanstack/react-query'
import { DataError } from '@shared/domain/errors.ts'

type AsyncKeys<T> = { [K in keyof T]: T[K] extends (...args: never[]) => Promise<unknown> ? K : never }[keyof T]

/**
 * What a failed chunk fetch means to the person: offline, wait for the network; online, try again (an old file name after a
 * deploy). The next call loads the chunk again.
 */
export function chunkLoadError(error: unknown): DataError {
  const online = onlineManager.isOnline() && (typeof navigator === 'undefined' || navigator.onLine !== false)
  return new DataError(online ? 'server' : 'offline', error instanceof Error ? error.message : undefined)
}

/**
 * `load` gives the real repository (made once). `asyncMethods` names every member that waits for it (a missing one is a compile
 * error), `now` holds the ones that answer at once. A failed chunk fetch rejects the call (`chunkLoadError`) and is tried again by
 * the next call. With `epoch` (the session's), a call made under one session never runs under another: it rejects
 * `unauthenticated` when the epoch moved while the chunk was loading.
 */
export function createLazyRepo<T extends object>(
  load: () => Promise<T>,
  asyncMethods: { readonly [K in AsyncKeys<T>]: true },
  now: Omit<T, AsyncKeys<T>>,
  epoch?: () => number,
): T {
  let loading: Promise<T> | undefined
  const repo = (): Promise<T> =>
    (loading ??= load().catch((error: unknown) => {
      loading = undefined
      throw chunkLoadError(error)
    }))
  const lazy = Object.fromEntries(
    (Object.keys(asyncMethods) as AsyncKeys<T>[]).map((name) => [
      name,
      (...args: unknown[]) => {
        const at = epoch?.()
        return repo().then((real) => {
          if (epoch && epoch() !== at) throw new DataError('unauthenticated')
          return (real[name] as (...a: unknown[]) => Promise<unknown>)(...args)
        })
      },
    ]),
  )
  return { ...lazy, ...now } as T
}
