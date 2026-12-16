// A repository whose code loads at its first call (SPEC §10.2). The market, the admin tools and the image upload are not needed
// to show the first feed page, so their code stays out of the entry chunk: the app holds this stand-in, and the first call loads
// the real repository (the provider also fetches the chunk when the browser is idle). Every listed method returns a promise.
// chat-lazy.ts does the same for the chat, which also has members that answer before the load.
import { onlineManager } from '@tanstack/react-query'
import { DataError } from '@shared/domain/errors.ts'

type AsyncKeys<T> = { [K in keyof T]: T[K] extends (...args: never[]) => Promise<unknown> ? K : never }[keyof T]

/**
 * `load` gives the real repository (made once). `asyncMethods` are the members that wait for it, `now` the ones that answer at
 * once. A failed chunk fetch rejects the call (`offline`, or `server` when online: an old file name after a deploy) and is tried
 * again by the next call.
 */
export function createLazyRepo<T extends object>(
  load: () => Promise<T>,
  asyncMethods: readonly AsyncKeys<T>[],
  now: Omit<T, AsyncKeys<T>>,
): T {
  let loading: Promise<T> | undefined
  const repo = (): Promise<T> =>
    (loading ??= load().catch((error: unknown) => {
      loading = undefined
      const online = onlineManager.isOnline() && (typeof navigator === 'undefined' || navigator.onLine !== false)
      throw new DataError(online ? 'server' : 'offline', error instanceof Error ? error.message : undefined)
    }))
  const lazy = Object.fromEntries(
    asyncMethods.map((name) => [
      name,
      (...args: unknown[]) => repo().then((real) => (real[name] as (...a: unknown[]) => Promise<unknown>)(...args)),
    ]),
  )
  return { ...lazy, ...now } as T
}
