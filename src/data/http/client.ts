// The one place the app talks HTTP to /api/data/* and /api/auth/* (SPEC §8.3, PLAN M2.10). Changes are never retried
// here or anywhere else; reads are retried once by the query options in hooks.ts.
import { onlineManager } from '@tanstack/react-query'
import type { z } from 'zod'
import { DataError } from '@shared/domain/errors.ts'
import { httpToDataError } from '@shared/http.ts'

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** The first request after the database has idled can take seconds (Review focus 8). */
export const REQUEST_TIMEOUT_MS = 15_000

export interface RequestOptions<T> {
  schema: z.ZodType<T>
  body?: unknown
  query?: Record<string, string | number | undefined>
  signal?: AbortSignal
  /** Defaults to the global fetch. */
  fetch?: typeof fetch
  /** Called for a 401 that means "no session" (not for a wrong password). */
  onUnauthorized?: () => void
  /** `false` for /api/auth/* successes, which are Better Auth's own JSON without `{ data }`. */
  envelope?: boolean
}

export async function request<T>(method: Method, path: string, opts: RequestOptions<T>): Promise<T> {
  if (!onlineManager.isOnline() || navigator.onLine === false) throw new DataError('offline')

  const url = new URL(path, window.location.origin)
  for (const [key, value] of Object.entries(opts.query ?? {})) if (value !== undefined) url.searchParams.set(key, String(value))

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, REQUEST_TIMEOUT_MS)
  const abort = () => controller.abort()
  opts.signal?.addEventListener('abort', abort)

  try {
    let response: Response
    let text: string
    try {
      const send = opts.fetch ?? fetch
      response = await send(url.href, {
        method,
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(opts.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
        signal: controller.signal,
      })
      text = await response.text()
    } catch (error) {
      if (timedOut) throw new DataError('server', 'The request timed out', 'timeout')
      if (opts.signal?.aborted) throw error
      throw new DataError(error instanceof TypeError ? 'offline' : 'server')
    }

    let json: unknown
    try {
      json = text === '' ? undefined : JSON.parse(text)
    } catch {
      if (response.ok) throw new DataError('server', 'Unreadable response')
    }

    if (!response.ok) {
      const error = httpToDataError(response.status, json)
      if (response.status === 401 && error.reason !== 'bad_credentials') opts.onUnauthorized?.()
      throw error
    }

    const payload =
      response.status === 204 || opts.envelope === false ? json : (json as { data?: unknown } | undefined)?.data
    const parsed = opts.schema.safeParse(payload)
    if (!parsed.success) throw new DataError('server', 'Unexpected response')
    return parsed.data
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', abort)
  }
}
