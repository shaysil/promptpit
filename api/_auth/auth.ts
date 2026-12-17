// The Better Auth instance (PLAN M2.7, SPEC §6.2, §6.12, §8.6). Server-only; takes an injected Db and ServerEnv, and only
// `getAuth()` reads the process environment.
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { addOAuthServerContext, APIError, createAuthMiddleware, getIP, getOAuthState } from 'better-auth/api'
import { admin } from 'better-auth/plugins'
import { isIP } from 'node:net'
import { eq } from 'drizzle-orm'
import { SESSION_MAX_IDLE_MS, SESSION_REFRESH_MS } from '../../shared/rules/session.ts'
import { displayNameSchema } from '../../shared/domain/schemas.ts'
import { newId } from '../../shared/domain/ids.ts'
import { type Db, getDb } from '../_db/client.ts'
import { account, rateLimit, session, user, verification } from '../_db/schema.ts'
import { ensureProfile } from '../_data/repos/profile.ts'
import { DEV_AUTH_URL, type ServerEnv, serverEnv } from '../_lib/env.ts'
import { isAdminEmail } from './admin-emails.ts'
import { inviteCodeMatches, inviteProof, inviteProofMatches } from './invite.ts'
import { checkInviteCode, INVITE_FAILURE_WINDOW, NO_IP_MULTIPLIER, SIGN_IN_FAILURE_WINDOW } from './lockout.ts'
import { providerDisplayName } from './social.ts'

export const AUTH_BASE_PATH = '/api/auth'
/** Where a sign-in that cannot return to its own screen lands (the Sign in page). */
export const SIGN_IN_ERROR_PATH = '/welcome'

/** Dev and e2e origins besides `DEV_AUTH_URL`: the e2e server (:5174) and the same servers reached by IP. Local database only. */
const DEV_EXTRA_ORIGINS = ['http://localhost:5174', 'http://127.0.0.1:5173', 'http://127.0.0.1:5174']

/** Origins that may send writes to the auth and data routes. */
export function trustedOriginsFor(env: ServerEnv): string[] {
  const origins = new Set([new URL(env.authUrl).origin])
  if (env.devTools) for (const origin of [DEV_AUTH_URL, ...DEV_EXTRA_ORIGINS]) origins.add(origin)
  return [...origins]
}

/** Headers that carry the client IP, in order. Never `x-forwarded-for`: a client can forge it. */
export const IP_HEADERS = ['x-real-ip', 'x-vercel-forwarded-for']

/**
 * Per-IP limits (Better Auth's counters live in Postgres, `rate_limit`, so they hold across serverless instances).
 * A class shares one Wi-Fi address, and the library's counter starts over only `window` seconds after the last request it
 * accepted (refused ones do not extend it), so `max` has to cover a whole busy stretch. `/get-session` runs on every
 * page load (the library's default of 100 per 10 s was too few). Guessing is held back in lockout.ts: passwords by the
 * per-email lockout, invite codes by the budget of wrong ones per IP.
 */
export const RATE_LIMIT_RULES = {
  '/get-session': { window: 10, max: 600 },
  '/sign-in/email': { window: 60, max: 20 },
  '/sign-up/email': { window: 3600, max: 200 },
  '/sign-in/social': { window: 60, max: 60 },
} as const

/** True when a configured header holds one valid IP address (what Better Auth's own IP lookup accepts). */
export function hasTrustedIp(headers: Headers): boolean {
  return IP_HEADERS.some((name) => {
    const value = headers.get(name)?.trim()
    return value !== undefined && value !== '' && isIP(value) !== 0
  })
}

/** The caller's address as Better Auth's limiter keys it (IPv6 by /64), or null when no trusted header holds one. */
export function trustedIp(headers: Headers): string | null {
  return hasTrustedIp(headers) ? getIP(headers, { advanced: { ipAddress: { ipAddressHeaders: IP_HEADERS } } }) : null
}

// Never repeats the code.
const badInvite = () => APIError.from('FORBIDDEN', { message: 'Invalid invite code', code: 'BAD_INVITE' })
const inviteLocked = (retryAfter: number) =>
  new APIError('TOO_MANY_REQUESTS', { message: 'Too many wrong invite codes', code: 'INVITE_LOCKED' }, { 'x-retry-after': String(retryAfter) })

/** Provider access, refresh and ID tokens are only needed during the callback, so none is ever stored. */
const NO_TOKENS = { accessToken: null, refreshToken: null, idToken: null }

/**
 * Better Auth and lockout.ts share the `rate_limit` table. When one of its counters starts over, the library deletes
 * every row older than the longest window it knows of, and it does not look inside a rule written as a function (all of
 * ours are): left alone it keeps rows for 60 s, wiping the failure counts. One rule written as an object, with the
 * longest window anything here relies on, makes it keep them. The path is not on the handler's allow-list, so no request
 * ever meets this rule.
 */
const RETENTION_RULE = {
  window: Math.max(...Object.values(RATE_LIMIT_RULES).map((rule) => rule.window), SIGN_IN_FAILURE_WINDOW, INVITE_FAILURE_WINDOW),
  max: 1,
}

function customRules() {
  const rule = (base: { window: number; max: number }) => (request: Request) => ({
    window: base.window,
    max: hasTrustedIp(request.headers) ? base.max : base.max * NO_IP_MULTIPLIER,
  })
  const perRequest = Object.fromEntries(Object.entries(RATE_LIMIT_RULES).map(([path, base]) => [path, rule(base)]))
  return { ...perRequest, '/__retention': RETENTION_RULE }
}

function configure(opts: { db: Db; env: ServerEnv; now: () => Date }) {
  const { db, env, now } = opts
  // An ADMIN_EMAILS address is only a claim until a provider (GitHub, Google) has verified it: an email + password
  // sign-up proves nothing, so anyone holding the invite code could otherwise register the owner's address (SEC.1).
  const roleFor = (email: string, emailVerified: boolean | null | undefined): 'admin' | 'user' =>
    emailVerified === true && isAdminEmail(email, env.adminEmails) ? 'admin' : 'user'
  /** Throws unless `given` is the invite code and the caller's address has wrong codes to spare (lockout.ts). */
  const requireInviteCode = async (given: unknown, headers: Headers | undefined): Promise<void> => {
    const verdict = await checkInviteCode(db, trustedIp(headers ?? new Headers()), () => inviteCodeMatches(given, env.inviteCode))
    if (verdict.outcome === 'locked') throw inviteLocked(verdict.retryAfter)
    if (verdict.outcome === 'wrong') throw badInvite()
  }

  return betterAuth({
    appName: 'PromptPit',
    baseURL: env.authUrl,
    basePath: AUTH_BASE_PATH,
    secret: env.authSecret,
    trustedOrigins: trustedOriginsFor(env),
    // Transactions on: a sign-up writes `user` and `account` together, or neither.
    database: drizzleAdapter(db, { provider: 'pg', transaction: true, schema: { user, session, account, verification, rateLimit } }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    // A provider with no credentials is not registered. `disableImplicitSignUp`: only a start that asked to sign up
    // (Create account, with the invite code) may create an account.
    socialProviders: {
      ...(env.oauth.github ? { github: { ...env.oauth.github, disableImplicitSignUp: true } } : {}),
      ...(env.oauth.google ? { google: { ...env.oauth.google, disableImplicitSignUp: true } } : {}),
    },
    // Connecting from Settings (signed in) may use another address than the account's; people often do on GitHub. It
    // changes only that explicit link: the automatic one at sign-in still matches on the same verified email.
    // `requireLocalEmailVerified` is the library's default, kept explicit: an email + password account made before the
    // owner's own Google sign-in must not be linked to it while its email is unproven (SEC.1).
    account: { accountLinking: { allowDifferentEmails: true, requireLocalEmailVerified: true } },
    // A callback that cannot return to the screen it started from (used or expired state) lands on Sign in.
    onAPIError: { errorURL: new URL(SIGN_IN_ERROR_PATH, env.authUrl).href },
    // A session not used for 24 h expires, and every use after the first hour renews it (sliding), SPEC §6.1. The app
    // itself signs a person out after 1 h without activity (src/data/idle.ts); this is the cap for a device that is gone.
    session: { expiresIn: SESSION_MAX_IDLE_MS / 1000, updateAge: SESSION_REFRESH_MS / 1000 },
    plugins: [admin({ defaultRole: 'user', adminRoles: ['admin'] })],
    rateLimit: { enabled: true, storage: 'database', customRules: customRules() },
    advanced: {
      database: { generateId: () => newId() },
      useSecureCookies: env.authUrl.startsWith('https://'),
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
      ipAddress: { ipAddressHeaders: IP_HEADERS },
      // Better Auth turns its callbackURL check off under NODE_ENV=test unless told otherwise.
      disableOriginCheck: false,
    },
    // Only the message: error objects carry SQL parameters (emails, hashes) that must not reach the logs.
    logger: {
      level: 'warn',
      log: (level, message) => {
        if (level === 'error') console.error(`[auth] ${message}`)
        else if (level === 'warn') console.warn(`[auth] ${message}`)
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/sign-in/social' || ctx.path === '/link-social') {
          const body = (ctx.body ?? {}) as { idToken?: unknown; requestSignUp?: unknown; additionalData?: { inviteCode?: unknown } | null }
          // The ID-token variant signs in without the redirect, so without the invite proof in the state. Not used.
          if (body.idToken !== undefined) throw APIError.from('FORBIDDEN', { message: 'Not allowed', code: 'ID_TOKEN_NOT_ALLOWED' })
          // Better Auth copies `additionalData` into the OAuth state it stores, and the invite code arrives in it: read
          // it here, then remove it. In place, because a returned context is merged over the body and would keep it.
          const given = body.additionalData?.inviteCode
          delete body.additionalData
          if (ctx.path === '/link-social' || !body.requestSignUp) return
          await requireInviteCode(given, ctx.headers)
          // Kept server-side with the OAuth state; the client cannot write `serverContext`. A proof, not the code.
          // (A code only matches when there is one.)
          await addOAuthServerContext({ inviteProof: inviteProof(env.inviteCode!, env.authSecret) })
          return
        }
        if (ctx.path !== '/sign-up/email') return
        const body = (ctx.body ?? {}) as { inviteCode?: unknown; name?: unknown; image?: unknown }
        // Before any row is written.
        await requireInviteCode(body.inviteCode, ctx.headers)
        // The same display-name rule as a profile edit: trimmed, 1 to 60 code points. The trimmed value is what is stored.
        const name = displayNameSchema.safeParse(body.name)
        if (!name.success) throw APIError.from('BAD_REQUEST', { message: 'Invalid name', code: 'INVALID_NAME' })
        // There are no profile pictures (avatars are initials, SPEC §6.9).
        if (body.image !== undefined && body.image !== null && body.image !== '') {
          throw APIError.from('BAD_REQUEST', { message: 'Images are not supported', code: 'INVALID_IMAGE' })
        }
        return { context: { body: { ...(ctx.body as object), name: name.data } } }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // The gate on every new account, whatever route asks for it (fail closed): email sign-up (checked by the hook
          // above), or a provider callback whose server-side state proves a still-current invite code, with a verified
          // email. No profile pictures, so `image` is always null (a provider's photo is dropped), never ''.
          before: async (created, ctx) => {
            const data = { ...created, image: null, role: roleFor(created.email, created.emailVerified) }
            if (ctx?.path === '/sign-up/email') return { data }
            if (ctx?.path !== '/callback/:id') throw APIError.from('FORBIDDEN', { message: 'Not allowed', code: 'SIGN_UP_NOT_ALLOWED' })
            const proof = (await getOAuthState())?.serverContext?.inviteProof
            if (!inviteProofMatches(proof, env.inviteCode, env.authSecret)) throw badInvite()
            if (created.emailVerified !== true) {
              throw APIError.from('FORBIDDEN', { message: 'Email not verified', code: 'email_not_verified' })
            }
            return { data: { ...data, name: providerDisplayName(created.name, created.email) } }
          },
          // Runs after the sign-up transaction commits (Better Auth queues it), so it cannot be part of it. The profile,
          // the alert preferences and the welcome package go in one transaction of their own and are idempotent: a
          // failure here is logged by name and repaired on the next sign-in or `GET /me` (ensureProfile).
          after: async (created) => {
            try {
              await ensureProfile(db, created, now())
            } catch (error) {
              console.error(`[auth] profile setup failed (${error instanceof Error ? error.name : typeof error})`)
            }
          },
        },
      },
      account: {
        create: { before: async (row) => ({ data: { ...row, ...NO_TOKENS } }) },
        update: { before: async (row) => ({ data: { ...row, ...NO_TOKENS } }) },
      },
      session: {
        create: {
          // Sign-in: the ADMIN_EMAILS list and a verified email decide the role (promotes and demotes: an account whose
          // email stopped being verified, by an admin's password reset, is a member again at its next sign-in), and a
          // missing profile is repaired. By then a provider sign-in has already marked a matching email verified.
          // Sign-up is skipped: the new user row is not committed yet (its transaction is still open), and a second
          // pooled connection here could deadlock a busy pool.
          before: async (created, ctx) => {
            if (ctx?.path === '/sign-up/email') return
            const [row] = await db.select({ id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified, role: user.role }).from(user).where(eq(user.id, created.userId))
            if (!row) return
            const wanted = roleFor(row.email, row.emailVerified)
            if (row.role !== wanted) await db.update(user).set({ role: wanted }).where(eq(user.id, row.id))
            try {
              await ensureProfile(db, row, now())
            } catch (error) {
              console.error(`[auth] profile repair failed (${error instanceof Error ? error.name : typeof error})`)
            }
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof configure>

export function createAuth(opts: { db: Db; env: ServerEnv; now?: () => Date }): Auth {
  return configure({ db: opts.db, env: opts.env, now: opts.now ?? (() => new Date()) })
}

let memo: Auth | undefined

/** One instance per process, from the real environment and database. Throws under Vitest (inject a Db and use createAuth). */
export function getAuth(): Auth {
  memo ??= createAuth({ db: getDb(), env: serverEnv() })
  return memo
}
