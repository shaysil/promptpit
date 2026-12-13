// Request helpers for route and auth tests (PLAN M2.7): real Better Auth on an injected test database, real session
// cookies, requests that go through the same handlers the functions export. Nothing here reads DATABASE_URL.
import { eq } from 'drizzle-orm'
import type { Db } from '../_db/client.ts'
import { session, user } from '../_db/schema.ts'
import { createAuth, trustedOriginsFor, type Auth } from '../_auth/auth.ts'
import { createAuthHandler } from '../_auth/handler.ts'
import { serverEnv, type ServerEnv } from '../_lib/env.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { createDataRoutes } from '../_data/routes/index.ts'
import { createRouter } from '../_data/router.ts'
import { MemoryBlobStore } from './memory-blob-store.ts'

export const TEST_ORIGIN = 'http://localhost:5173'

/** The ServerEnv of the PLAN M2.7 tests: invite `Cohort-7`, admin `owner@x.io`, origin http://localhost:5173. */
export function testEnv(overrides: Partial<ServerEnv> = {}): ServerEnv {
  return {
    ...serverEnv({ INVITE_CODE: 'Cohort-7', ADMIN_EMAILS: 'owner@x.io', BETTER_AUTH_URL: TEST_ORIGIN }),
    ...overrides,
  }
}

export interface Call {
  method?: string
  headers?: Record<string, string>
  body?: unknown
  /** `name=value; name2=value2`, as a browser would send it. */
  cookie?: string
  /** Defaults to the app origin for writes. Pass `null` to send none. */
  origin?: string | null
  /** Client IP for the rate limiter (`x-real-ip`). */
  ip?: string
}

export interface SignUp {
  name?: string
  email?: string
  password?: string
  inviteCode?: unknown
}

export interface TestApp {
  auth: Auth
  /** The blob store the routes use: in memory, one per app. */
  blobs: MemoryBlobStore
  env: ServerEnv
  /** The `api/auth` handler. */
  authFetch(path: string, call?: Call): Promise<Response>
  /** The `api/data` router. */
  dataFetch(path: string, call?: Call): Promise<Response>
  /** POST /api/auth/sign-up/email; `inviteCode` defaults to a valid one. */
  signUp(input?: SignUp, call?: Call): Promise<Response>
  signIn(email: string, password: string, call?: Call): Promise<Response>
  /**
   * Signs up, then marks the email verified straight in the test database (what a GitHub or Google sign-in with that
   * address would have proven; SEC.1) and signs in (its session replaces the sign-up's), so an ADMIN_EMAILS address gets the admin role. Returns the sign-in.
   */
  signUpVerified(input?: SignUp, call?: Call): Promise<Response>
}

/** The cookies a response sets, as one `Cookie` request header value. */
export function cookieOf(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0]!)
    .filter((pair) => !pair.endsWith('='))
    .join('; ')
}

export function createTestApp(
  db: Db,
  opts: { env?: Partial<ServerEnv>; now?: () => Date; linkPreview?: RouteDeps['linkPreview']; blobs?: MemoryBlobStore; hub?: RouteDeps['hub'] } = {},
): TestApp {
  const env = testEnv(opts.env)
  const auth = createAuth({ db, env, ...(opts.now ? { now: opts.now } : {}) })
  const blobs = opts.blobs ?? new MemoryBlobStore()
  const trusted = trustedOriginsFor(env)
  const authHandler = createAuthHandler({ auth: () => auth, db: () => db, trustedOrigins: () => trusted, ...(opts.hub ? { hub: opts.hub } : {}) })
  // The GitHub token comes from the test env (unset unless a test passes one), never from process.env.
  const dataRouter = createRouter(
    createDataRoutes({ db: () => db, auth: () => auth, env: () => env, githubToken: () => env.githubToken,
      blobs: () => blobs,
      // A link post reads its page's preview; tests never reach the network, so by default no page answers.
      linkPreview:
        opts.linkPreview ??
        (async () => {
          throw new Error('no network in tests')
        }),
      ...(opts.now ? { now: opts.now } : {}),
      ...(opts.hub ? { hub: opts.hub } : {}) }),
    { allowedOrigins: () => trusted },
  )

  const build = (path: string, call: Call = {}): Request => {
    const method = call.method ?? (call.body !== undefined ? 'POST' : 'GET')
    const headers = new Headers(call.headers)
    if (call.cookie) headers.set('cookie', call.cookie)
    if (call.ip) headers.set('x-real-ip', call.ip)
    const origin = call.origin === undefined ? (method === 'GET' ? null : TEST_ORIGIN) : call.origin
    if (origin) headers.set('origin', origin)
    let body: string | undefined
    if (call.body !== undefined) {
      body = typeof call.body === 'string' ? call.body : JSON.stringify(call.body)
      // A test may name its own type (a form post, say).
      if (!headers.has('content-type')) headers.set('content-type', 'application/json')
    }
    return new Request(new URL(path, TEST_ORIGIN), { method, headers, ...(body !== undefined ? { body } : {}) })
  }

  const app: TestApp = {
    auth,
    blobs,
    env,
    authFetch: (path, call) => authHandler(build(path, call)),
    dataFetch: (path, call) => dataRouter(build(path, call)),
    signUp: (input = {}, call = {}) =>
      app.authFetch('/api/auth/sign-up/email', {
        ...call,
        body: {
          name: input.name ?? 'Maya Rosen',
          email: input.email ?? 'maya@x.io',
          password: input.password ?? 'longenough',
          inviteCode: 'inviteCode' in input ? input.inviteCode : 'Cohort-7',
          ...(call.body as object | undefined),
        },
      }),
    signIn: (email, password, call = {}) => app.authFetch('/api/auth/sign-in/email', { ...call, body: { email, password } }),
    signUpVerified: async (input = {}, call = {}) => {
      const signedUp = await app.signUp(input, call)
      if (signedUp.status !== 200) return signedUp
      const email = input.email ?? 'maya@x.io'
      const [row] = await db.update(user).set({ emailVerified: true }).where(eq(user.email, email.toLowerCase())).returning({ id: user.id })
      // The sign-up's own session goes, so the account ends up with one session, as after a plain sign-up.
      if (row) await db.delete(session).where(eq(session.userId, row.id))
      return app.signIn(email, input.password ?? 'longenough', call)
    },
  }
  return app
}
