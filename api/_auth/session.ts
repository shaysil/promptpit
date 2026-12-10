// Who is calling (PLAN M2.7, SPEC §8.5, §6.12). Data routes and the GitHub proxy routes use these, never Better Auth's
// session objects directly. Server-only.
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

/** Better Auth stores `role` as a string, in principle a comma-separated list; only the word `admin` makes an admin. */
const roleOf = (role: string | null | undefined): SessionUser['role'] =>
  role?.split(',').some((r) => r.trim() === 'admin') ? 'admin' : 'member'

/** The signed-in person, or null: no cookie, an unknown or expired session, a banned account. */
export async function getSessionUser(request: Request, auth: Auth = getAuth()): Promise<SessionUser | null> {
  const found = await auth.api.getSession({ headers: request.headers })
  // Blocking deletes the sessions, but a sign-in already under way can still write one just after.
  if (!found || found.user.banned) return null
  return { userId: found.user.id, email: found.user.email, role: roleOf(found.user.role) }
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
