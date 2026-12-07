// What every HTTP repository needs: the cache, the transport, the "is this me" check and stale-priming guards.
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import type { z } from 'zod'
import { DataError } from '@shared/domain/errors.ts'
import type { Method } from './client'
import type { HttpSession } from './session'

export type Call = <T>(method: Method, path: string, schema: z.ZodType<T>, body?: unknown) => Promise<T>

export interface HttpContext {
  queryClient: QueryClient
  session: HttpSession
  /** A data route: unwraps `{ data }` and validates it. */
  call: Call
  /**
   * Rejects `forbidden`, with no request, when `userId` is not the signed-in person. Requests never carry an actor
   * id; the server takes it from the cookie.
   */
  me(userId: string): Promise<void>
  invalidate(...queryKeys: QueryKey[]): void
  /** Marks `key` as changed here, so a read that started earlier does not prime the cache with the old value. */
  touch(key: string): void
  mark(): number
  touchedSince(key: string, mark: number): boolean
}

export function createContext(queryClient: QueryClient, session: HttpSession, call: Call): HttpContext {
  let sequence = 0
  const touched = new Map<string, number>()
  return {
    queryClient,
    session,
    call,
    async me(userId) {
      const info = await session.known()
      if (!info) throw new DataError('unauthenticated')
      if (info.user.id !== userId) throw new DataError('forbidden')
    },
    invalidate(...queryKeys) {
      for (const queryKey of queryKeys) void queryClient.invalidateQueries({ queryKey })
    },
    touch: (key) => void touched.set(key, ++sequence),
    mark: () => sequence,
    touchedSince: (key, mark) => (touched.get(key) ?? 0) > mark,
  }
}

/** `undefined` instead of a `not_found` rejection. */
export async function orUndefined<T>(promise: Promise<T>): Promise<T | undefined> {
  try {
    return await promise
  } catch (error) {
    if (error instanceof DataError && error.code === 'not_found') return undefined
    throw error
  }
}
