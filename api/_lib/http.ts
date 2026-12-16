// Response helpers and the error boundary every route uses (SPEC §8.5). Server-only.
// Bodies are `{ data }` or `{ error: { code, message, reason? } }`.
import type { z } from 'zod'
import { DataError, type DataErrorReason } from '../../shared/domain/errors.ts'
import { type ApiErrorBody, type ApiErrorCode, dataErrorToHttp } from '../../shared/http.ts'

export interface JsonOptions {
  status?: number
  /** `private, max-age=N`, for session-gated proxy routes. */
  maxAge?: number
  /** `public, s-maxage=N` (+ `stale-while-revalidate=M` with `swr`). */
  sMaxAge?: number
  swr?: number
  noStore?: boolean
}

function cacheControl(opts: JsonOptions): string | undefined {
  if (opts.noStore) return 'no-store'
  if (opts.maxAge !== undefined) return `private, max-age=${opts.maxAge}`
  if (opts.sMaxAge !== undefined) {
    return `public, s-maxage=${opts.sMaxAge}${opts.swr !== undefined ? `, stale-while-revalidate=${opts.swr}` : ''}`
  }
  return undefined
}

/** A JSON `{ data }` response. Without a caching option no Cache-Control is set (the data router adds `no-store`). */
export function json<T>(data: T, opts: JsonOptions = {}): Response {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8' })
  const cache = cacheControl(opts)
  if (cache) headers.set('Cache-Control', cache)
  const status = opts.status ?? 200
  // 204 and 304 must not carry a body (the Response constructor throws).
  if (status === 204 || status === 304) return new Response(null, { status, headers })
  return new Response(JSON.stringify({ data }), { status, headers })
}

/** A JSON `{ error }` response, never cached. */
export function apiError(code: ApiErrorCode, message: string, status: number, reason?: DataErrorReason): Response {
  const body: ApiErrorBody = { error: { code, message, ...(reason ? { reason } : {}) } }
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

/** Bad query, params or body. `handle` answers 400 `invalid_input`; the message never repeats the input. */
export class InvalidInputError extends Error {
  constructor(message = 'Invalid input') {
    super(message)
    this.name = 'InvalidInputError'
  }
}

function describeIssues(error: z.ZodError): string {
  const parts = error.issues.slice(0, 5).map((issue) => {
    const path = issue.path.join('.')
    return path ? `${path}: ${issue.message}` : issue.message
  })
  return parts.join('; ') || 'Invalid input'
}

/** The router's rewrite parameter (see api/_data/router.ts). Never part of a route's own query. */
export const REWRITE_PARAM = '__path'

/** Validates the query string with `schema`. Repeated keys: the last wins. */
export function parseQuery<T>(request: Request, schema: z.ZodType<T>): T {
  const url = new URL(request.url)
  url.searchParams.delete(REWRITE_PARAM)
  const result = schema.safeParse(Object.fromEntries(url.searchParams))
  if (!result.success) throw new InvalidInputError(describeIssues(result.error))
  return result.data
}

async function readLimited(request: Request, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) throw new InvalidInputError('Request body too large')
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new InvalidInputError('Request body too large')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Reads and validates a JSON body. Non-JSON, over `maxBytes` (default 200,000) or a schema mismatch -> InvalidInputError. */
export async function parseBody<T>(request: Request, schema: z.ZodType<T>, maxBytes = 200_000): Promise<T> {
  return parseText(await readLimited(request, maxBytes), schema)
}

/** Like `parseBody`, but an empty body (none sent, or only white space) is read as `whenEmpty` and still checked by the schema. */
export async function parseOptionalBody<T>(request: Request, schema: z.ZodType<T>, whenEmpty: unknown, maxBytes = 200_000): Promise<T> {
  const text = await readLimited(request, maxBytes)
  if (text.trim() === '') return parseValue(whenEmpty, schema)
  return parseText(text, schema)
}

function parseText<T>(text: string, schema: z.ZodType<T>): T {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new InvalidInputError('Request body must be JSON')
  }
  return parseValue(raw, schema)
}

function parseValue<T>(raw: unknown, schema: z.ZodType<T>): T {
  const result = schema.safeParse(raw)
  if (!result.success) throw new InvalidInputError(describeIssues(result.error))
  return result.data
}

/**
 * The error boundary: InvalidInputError -> 400, DataError -> its mapped status (+ reason), anything else -> 500
 * "Something went wrong". Only the error's name is logged: messages can hold SQL or values.
 */
export function handle(fn: (request: Request) => Promise<Response>): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      return await fn(request)
    } catch (error) {
      if (error instanceof InvalidInputError) return apiError('invalid_input', error.message, 400)
      if (error instanceof DataError) {
        const { status, code } = dataErrorToHttp(error.code)
        const message = status === 500 ? 'Something went wrong' : error.message
        return apiError(code, message, status, error.reason)
      }
      console.error(`[api] unhandled ${error instanceof Error ? error.name : typeof error}`)
      return apiError('server_error', 'Something went wrong', 500)
    }
  }
}

function normalizeOrigin(value: string): string | undefined {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined
  } catch {
    return undefined
  }
}

/** True when the Origin header equals the request's own origin or one of `allowed` (empty entries are ignored). */
export function sameOrigin(request: Request, allowed: readonly string[]): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return false
  const given = normalizeOrigin(origin)
  if (!given) return false
  if (given === normalizeOrigin(request.url)) return true
  return allowed.some((entry) => entry !== '' && normalizeOrigin(entry) === given)
}
