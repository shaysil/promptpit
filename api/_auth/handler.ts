// The HTTP face of Better Auth (PLAN M2.7, SPEC §8.5): URL normalisation for the rewritten shape, an allow-list of the
// endpoints the app uses, the origin check, and Better Auth's error bodies turned into the project's `{ error }` envelope.
// Server-only.
import { eq } from 'drizzle-orm'
import { DataError, type DataErrorReason } from '../../shared/domain/errors.ts'
import { SOCIAL_PROVIDERS } from '../../shared/domain/social.ts'
import type { ApiErrorCode } from '../../shared/http.ts'
import { decodeSegments, resolvePrefixedPath } from '../_data/router.ts'
import type { Db } from '../_db/client.ts'
import { user } from '../_db/schema.ts'
import { apiError, handle, sameOrigin } from '../_lib/http.ts'
import { publisherOf, type Publisher } from '../_realtime/publisher.ts'
import { WS_CLOSE } from '../../shared/rules/realtime.ts'
import { AUTH_BASE_PATH, type Auth, SIGN_IN_ERROR_PATH } from './auth.ts'
import { claimSignInAttempt } from './lockout.ts'
import { findSession } from './session.ts'

/**
 * The Better Auth endpoints the app uses; everything else (update-user, the admin plugin's own routes, list-sessions,
 * password reset, ...) answers 404 here. The admin plugin is used server-side only (`auth.api.*`), never over HTTP.
 */
const ALLOWED: Record<string, 'GET' | 'POST'> = {
  '/get-session': 'GET',
  '/sign-up/email': 'POST',
  '/sign-in/email': 'POST',
  '/sign-out': 'POST',
  '/change-password': 'POST',
  '/sign-in/social': 'POST',
  '/callback/github': 'GET',
  '/callback/google': 'GET',
  // Settings, "Connected sign-ins": connect one while signed in, and which ones the account has.
  '/link-social': 'POST',
  '/list-accounts': 'GET',
  // Not a Better Auth route: answered below.
  '/providers': 'GET',
}

/** The allowed paths that act on a session someone already has, so they check for a block first (see `findSession`). */
const BLOCK_CHECKED = new Set(['/get-session', '/link-social', '/list-accounts', '/change-password'])

/** The paths that end a session or its credentials: once they succeed, the live connections that rest on it close (RC.9). */
const CLOSES_SOCKETS = new Set(['/sign-out', '/change-password'])

/**
 * The routes whose body this file reads or has a say in. Better Auth would also take a form post on some of them, which
 * the checks here cannot read (it would pass by the lockout of an email), so only JSON gets through.
 */
const JSON_ONLY = new Set(['/sign-up/email', '/sign-in/email', '/sign-in/social'])

/**
 * True when the header starts with the media type `application/json`; parameters such as `charset` may follow. Matched
 * on the value as sent: JS's `trim()` would also drop characters (a no-break space) that Better Auth does not.
 */
const isJson = (headers: Headers): boolean => /^application\/json[ \t]*(;|$)/i.test(headers.get('content-type') ?? '')

/**
 * The request Better Auth should see, or a response to send instead. Two URL shapes reach the function (the same two as
 * the data router): the original `/api/auth/sign-in/email`, or, behind a platform rewrite (not used in production), `/api/auth?__path=sign-in/email`.
 * Better Auth matches routes on the pathname against its basePath, so the second shape is turned back into the first
 * (other query parameters kept, `__path` dropped). The path is rebuilt from the allow-list entry, never from the input.
 */
export function normalizeAuthRequest(request: Request): { request: Request; path: string } | Response {
  const resolved = resolvePrefixedPath(new URL(request.url), AUTH_BASE_PATH)
  if (!resolved) return apiError('not_found', 'Not found', 404)
  const segments = decodeSegments(resolved.path)
  if (!segments) return apiError('not_found', 'Not found', 404)
  const path = '/' + segments.join('/')
  const method = ALLOWED[path]
  if (!method) return apiError('not_found', 'Not found', 404)
  if (request.method.toUpperCase() !== method) {
    const response = apiError('not_found', 'Method not allowed', 405)
    response.headers.set('Allow', method)
    return response
  }
  const url = new URL(resolved.url)
  url.pathname = AUTH_BASE_PATH + path
  const init: RequestInit & { duplex?: 'half' } = { method: request.method, headers: request.headers }
  if (request.method !== 'GET') {
    init.body = request.body
    init.duplex = 'half'
  }
  return { request: new Request(url, init), path }
}

interface Mapped {
  status: number
  code: ApiErrorCode
  message: string
  reason?: DataErrorReason
}

function map(status: number, code: string | undefined): Mapped {
  switch (code) {
    case 'BAD_INVITE':
      return { status: 403, code: 'forbidden', message: 'Invalid invite code', reason: 'bad_invite' }
    case 'INVITE_LOCKED':
      return { status: 429, code: 'rate_limited', message: 'Too many wrong invite codes. Try again later.' }
    // An admin blocked the account (the admin plugin's ban). Only reached with the right password.
    case 'BANNED_USER':
      return { status: 403, code: 'forbidden', message: 'This account is blocked', reason: 'blocked' }
    case 'PASSWORD_TOO_SHORT':
    case 'PASSWORD_TOO_LONG':
      return { status: 400, code: 'invalid_input', message: 'Password length is not allowed', reason: 'weak_password' }
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return { status: 409, code: 'conflict', message: 'That email is already registered', reason: 'email_taken' }
    case 'INVALID_EMAIL_OR_PASSWORD':
      return { status: 401, code: 'unauthenticated', message: 'Wrong email or password', reason: 'bad_credentials' }
    case 'INVALID_PASSWORD':
      return { status: 400, code: 'invalid_input', message: 'Wrong password', reason: 'bad_credentials' }
  }
  if (status === 429) return { status, code: 'rate_limited', message: 'Too many attempts. Try again later.' }
  if (status === 401) return { status, code: 'unauthenticated', message: 'Sign in first' }
  if (status === 403) return { status, code: 'forbidden', message: 'Not allowed' }
  if (status === 404) return { status, code: 'not_found', message: 'Not found' }
  if (status === 409) return { status, code: 'conflict', message: 'Conflict' }
  if (status >= 400 && status < 500) return { status: 400, code: 'invalid_input', message: 'Invalid input' }
  return { status: 500, code: 'server_error', message: 'Something went wrong' }
}

/** Better Auth's own error code, when the response carries one. */
async function errorCode(response: Response): Promise<string | undefined> {
  if (response.status < 400) return undefined
  try {
    const body = (await response.clone().json()) as { code?: unknown }
    return typeof body.code === 'string' ? body.code : undefined
  } catch {
    // not JSON (the rate limiter and 404s answer plain text or `{ message }`)
    return undefined
  }
}

async function errorResponse(response: Response, ctx: { path: string; db: Db; request: Request }): Promise<Response> {
  const code = await errorCode(response)
  let mapped = map(response.status, code)
  // Two sign-ups for one email at once: both pass the "is it taken" lookup and the loser hits the unique index, which
  // Better Auth reports as a generic failure. Say what happened when the email now exists.
  if (ctx.path === '/sign-up/email' && code === 'FAILED_TO_CREATE_USER' && (await emailExists(ctx.db, ctx.request))) {
    mapped = map(409, 'USER_ALREADY_EXISTS')
  }
  const result = apiError(mapped.code, mapped.message, mapped.status, mapped.reason)
  const retry = response.headers.get('x-retry-after')
  if (retry && /^\d+$/.test(retry)) result.headers.set('Retry-After', retry)
  return result
}

function tooMany(message: string, retryAfter: number): Response {
  const response = apiError('rate_limited', message, 429)
  response.headers.set('Retry-After', String(retryAfter))
  return response
}

/**
 * A callback is a page the browser navigates to, so a failure must land on a screen, not on a JSON error. Better Auth
 * redirects the failures it knows; this covers the rest.
 */
function callbackFailed(): Response {
  // Relative, so it needs no auth instance (building it may be what failed).
  const location = `${SIGN_IN_ERROR_PATH}?error=sign_in_failed`
  return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } })
}

/** The `email` of a JSON request body (consumes `request`), or undefined. */
async function emailFromBody(request: Request): Promise<string | undefined> {
  try {
    const body = (await request.json()) as { email?: unknown }
    return typeof body.email === 'string' && body.email.trim() !== '' ? body.email : undefined
  } catch {
    return undefined
  }
}

async function emailExists(db: Db, request: Request): Promise<boolean> {
  const email = await emailFromBody(request)
  if (!email) return false
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email.trim().toLowerCase()))
  return row !== undefined
}

interface PublicUser {
  id: string
  name: string
  email: string
  role: string | null
  image?: string
}

function publicUser(raw: unknown): PublicUser | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const u = raw as Record<string, unknown>
  if (typeof u.id !== 'string' || typeof u.name !== 'string' || typeof u.email !== 'string') return undefined
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: typeof u.role === 'string' ? u.role : null,
    ...(typeof u.image === 'string' && u.image !== '' ? { image: u.image } : {}),
  }
}

function withBody(response: Response, body: unknown): Response {
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return new Response(JSON.stringify(body), { status: response.status, statusText: response.statusText, headers })
}

/**
 * What the browser gets back from a successful call: for list-accounts, the provider ids alone; otherwise the person (no ban fields) and, for get-session, when the session
 * ends. Never the session token (it is in the HttpOnly cookie and must stay out of script's reach), the IP address or
 * the user agent. Cookies and other headers are kept.
 */
async function trimSuccess(path: string, response: Response): Promise<Response> {
  if (path === '/list-accounts') {
    // Built from scratch, and an unreadable body throws (500): the library's rows never pass through. Each provider
    // once, however many of its accounts are connected.
    const rows = (await response.json()) as { providerId: string }[]
    const ids = [...new Set(rows.map((row) => row.providerId))].sort()
    return withBody(response, ids.map((providerId) => ({ providerId })))
  }
  if (path !== '/get-session' && path !== '/sign-up/email' && path !== '/sign-in/email') return response
  let data: unknown
  try {
    data = await response.clone().json()
  } catch {
    return response
  }
  if (data === null) return response
  const raw = data as { user?: unknown; session?: { expiresAt?: unknown } }
  const person = publicUser(raw.user)
  if (!person) return response
  const out =
    path === '/get-session'
      ? { user: person, session: { expiresAt: typeof raw.session?.expiresAt === 'string' ? raw.session.expiresAt : null } }
      : { user: person }
  return withBody(response, out)
}

/**
 * `(request) => Response` for the `GET` and `POST` exports of `api/auth/index.ts`. Writes need a same-origin `Origin`
 * (403 `bad_origin`). Success responses (including `Set-Cookie`) pass through unchanged and get `Cache-Control: no-store`.
 */
export function createAuthHandler(opts: {
  /** Thunks, so that importing `api/auth/index.ts` opens no pool and reads no secret (`getDb()` throws under Vitest). */
  auth: () => Auth
  db: () => Db
  trustedOrigins: () => string[]
  /** The live hub, for the connections to close on sign-out and password change. Without one nothing is closed. */
  hub?: () => Publisher
}): (request: Request) => Promise<Response> {
  return handle(async (request) => {
    if (request.method.toUpperCase() !== 'GET' && !sameOrigin(request, opts.trustedOrigins())) {
      return apiError('bad_origin', 'Cross-origin requests are not allowed', 403, 'bad_origin')
    }
    const normalized = normalizeAuthRequest(request)
    if (normalized instanceof Response) return normalized
    if (normalized.path === '/providers') {
      const configured = opts.auth().options.socialProviders ?? {}
      const response = Response.json({ providers: SOCIAL_PROVIDERS.filter((provider) => provider in configured) })
      response.headers.set('Cache-Control', 'no-store')
      return response
    }
    if (JSON_ONLY.has(normalized.path)) {
      if (!isJson(normalized.request.headers)) return apiError('invalid_input', 'Request body must be JSON', 415)
      // Better Auth reads the header its own way (a list can hold a second type): it gets ours, not the client's.
      normalized.request.headers.set('content-type', 'application/json')
    }
    // `disableRefresh`: renewing is left to the endpoint, which also re-sends the cookie. get-session goes on when
    // blocked: the session is gone by then, so it answers null and clears the cookie.
    // Read before the call (the call deletes the session on sign-out), used after it to close the live connections.
    let known: Awaited<ReturnType<typeof findSession>> | undefined
    if (BLOCK_CHECKED.has(normalized.path) || CLOSES_SOCKETS.has(normalized.path)) {
      known = await findSession(normalized.request.headers, opts.auth(), { disableRefresh: true })
      if (known === 'blocked' && BLOCK_CHECKED.has(normalized.path) && normalized.path !== '/get-session') {
        return apiError('forbidden', 'This account is blocked', 403, 'blocked')
      }
    }
    const isCallback = normalized.path.startsWith('/callback/')
    // Keep a copy for the checks around the call: the handler consumes the body.
    const spare = ['/sign-up/email', '/sign-in/email'].includes(normalized.path) ? normalized.request.clone() : undefined

    // Failed sign-ins are limited per email: a try is taken before Better Auth looks at the password, or refused.
    const email = normalized.path === '/sign-in/email' && spare ? await emailFromBody(spare.clone()) : undefined
    const attempt = email ? await claimSignInAttempt(opts.db(), email) : undefined
    if (attempt && 'retryAfter' in attempt) {
      return tooMany('Too many failed sign-ins for this email. Try again later.', attempt.retryAfter)
    }

    let response: Response
    let wrongPassword = false
    try {
      response = await opts.auth().handler(normalized.request)
      wrongPassword = attempt !== undefined && (await errorCode(response)) === 'INVALID_EMAIL_OR_PASSWORD'
    } catch (error) {
      if (error instanceof DataError) throw error
      console.error(`[auth] unhandled ${error instanceof Error ? error.name : typeof error}`)
      return isCallback ? callbackFailed() : apiError('server_error', 'Something went wrong', 500)
    } finally {
      // However the call ended. If this fails, the try lapses by itself.
      await attempt?.settle(wrongPassword).catch(() => console.error('[auth] could not end a sign-in try'))
    }
    if (isCallback && response.status >= 400) return callbackFailed()
    if (response.status < 400) {
      // Sign-out ends that one session; a new password ends every connection of the person (the client refetches the session).
      if (known && known !== 'blocked') {
        if (normalized.path === '/sign-out') publisherOf(opts).closeSession(known.session.id)
        else if (normalized.path === '/change-password') publisherOf(opts).closeUser(known.user.id, WS_CLOSE.sessionEnded)
      }
      const trimmed = await trimSuccess(normalized.path, response)
      if (trimmed.headers.has('Cache-Control')) return trimmed
      const headers = new Headers(trimmed.headers)
      headers.set('Cache-Control', 'no-store')
      return new Response(trimmed.body, { status: trimmed.status, statusText: trimmed.statusText, headers })
    }
    return errorResponse(response, { path: normalized.path, db: opts.db(), request: spare ?? normalized.request })
  })
}
