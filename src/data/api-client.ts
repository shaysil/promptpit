// Fetch helper for the proxy routes (GitHub, link preview, embed check; SPEC §8.5). App data goes through src/data, never
// through here. Same-origin, cookie session; a response is validated with the route's zod schema from shared/api.ts.
import type { z } from 'zod'
import { type ApiErrorCode, apiErrorSchema } from '@shared/http.ts'

/** A failed proxy call. `code` is the server's `ApiErrorCode`, or `network` when no response arrived. */
export class ApiClientError extends Error {
  readonly code: ApiErrorCode | 'network'
  readonly status: number | undefined

  constructor(code: ApiErrorCode | 'network', message?: string, status?: number) {
    super(message ?? code)
    this.name = 'ApiClientError'
    this.code = code
    this.status = status
  }
}

function codeFromStatus(status: number): ApiErrorCode {
  if (status === 400) return 'invalid_input'
  if (status === 401) return 'unauthenticated'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not_found'
  if (status === 409) return 'conflict'
  if (status === 429) return 'rate_limited'
  if (status === 502 || status === 504) return 'upstream_error'
  return 'server_error'
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * GET `path` (an `/api/...` proxy route, query included) and return its `{ data }` parsed with `schema`.
 * 401 gives `unauthenticated`, a reply with an error envelope gives its code, no reply gives `network`, and a 200 that
 * fails the schema gives `server_error`. An aborted call rethrows the abort.
 */
export async function getJson<T>(path: string, schema: z.ZodType<T>, opts: { signal?: AbortSignal } = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(new URL(path, window.location.origin).href, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      ...(opts.signal ? { signal: opts.signal } : {}),
    })
  } catch (error) {
    if (opts.signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error
    throw new ApiClientError('network')
  }

  let body: unknown
  try {
    body = parseJson(await response.text())
  } catch (error) {
    if (opts.signal?.aborted) throw error
    throw new ApiClientError('network')
  }

  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(body)
    const code = response.status === 401 ? 'unauthenticated' : parsed.success ? parsed.data.error.code : codeFromStatus(response.status)
    throw new ApiClientError(code, parsed.success ? parsed.data.error.message : undefined, response.status)
  }

  const data = (body as { data?: unknown } | undefined)?.data
  const result = schema.safeParse(data)
  if (!result.success) throw new ApiClientError('server_error', 'Unexpected response', response.status)
  return result.data
}
