// Who is calling (PLAN M2.7, SPEC §8.5, §6.12). Data routes and the GitHub proxy routes use these, never Better Auth's
// session objects directly (the auth handler uses `findSession` for the block check). Server-only.
import { eq } from 'drizzle-orm'
import { DataError } from '../../shared/domain/errors.ts'
import { ensureProfile } from '../_data/repos/profile.ts'
import type { Db } from '../_db/client.ts'
import { profiles, user } from '../_db/schema.ts'
import { handle } from '../_lib/http.ts'
import { type Auth, getAuth } from './auth.ts'

export interface SessionUser {
  userId: string
  email: string
  role: 'member' | 'admin'
}

/**
 * Better Auth stores `role` as a string, in principle a comma-separated list; only the word `admin` makes an admin, and
 * only for a verified email (SEC.1). Checked on every request, so an admin made under the old rule, or whose email
 * stopped being verified, loses the role on a session that is still open.
 */
const roleOf = (role: string | null | undefined, emailVerified: boolean): SessionUser['role'] =>
  emailVerified && role?.split(',').some((r) => r.trim() === 'admin') ? 'admin' : 'member'

/**
 * The session these headers carry, null, or `'blocked'`. The library looks at a ban only when it creates a session, so
 * one written by a sign-in that raced the block would live on: a blocked person's sessions are deleted on sight. Bans
 * here never expire (no `banExpiresIn` is ever set), so `banned` alone decides.
 */
export async function findSession(headers: Headers, auth: Auth, opts: { disableRefresh?: boolean } = {}) {
  const found = await auth.api.getSession({ headers, query: opts })
  if (!found?.user.banned) return found
  await (await auth.$context).internalAdapter.deleteUserSessions(found.user.id)
  return 'blocked'
}

/** The signed-in person, or null: no cookie, an unknown or expired session, a banned account. */
export async function getSessionUser(request: Request, auth: Auth = getAuth()): Promise<SessionUser | null> {
  // No refresh: data routes (polling) never renew a session. Only `get-session` does (page load, the app's 30-minute
  // keep-alive while the person is active, sign-in), so a tab that is polling on its own cannot keep it alive (AU.1).
  const found = await findSession(request.headers, auth, { disableRefresh: true })
  if (!found || found === 'blocked') return null
  return { userId: found.user.id, email: found.user.email, role: roleOf(found.user.role, found.user.emailVerified === true) }
}

/** The signed-in person, or `DataError('unauthenticated')` (401). */
export async function requireSession(request: Request, auth: Auth = getAuth()): Promise<SessionUser> {
  const me = await getSessionUser(request, auth)
  if (!me) throw new DataError('unauthenticated', 'Sign in first')
  return me
}

/**
 * A signed-in person who has a profile: `requireSession`, then the profile is created if sign-up's profile step failed
 * (the same repair as `GET /me`). Data routes from M2.8 on use this, so posts, likes and friends never meet an account
 * with no profile row.
 */
export async function requireMember(request: Request, db: Db, auth: Auth = getAuth(), now: Date = new Date()): Promise<SessionUser> {
  const me = await requireSession(request, auth)
  const [has] = await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, me.userId))
  if (!has) {
    const [row] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, me.userId))
    if (!row) throw new DataError('unauthenticated', 'Sign in first')
    await ensureProfile(db, row, now)
  }
  return me
}

/** An admin, or `DataError('forbidden')` (403) for a member; `unauthenticated` without a session. */
export async function requireAdmin(request: Request, auth: Auth = getAuth()): Promise<SessionUser> {
  const me = await requireSession(request, auth)
  if (me.role !== 'admin') throw new DataError('forbidden', 'Admins only')
  return me
}

/** Wraps a handler so it runs only for a signed-in person, with the error boundary (`handle`) around it. */
export function withSession(
  fn: (request: Request, me: SessionUser) => Promise<Response>,
  auth?: Auth,
): (request: Request) => Promise<Response> {
  return handle(async (request) => fn(request, await requireSession(request, auth)))
}
