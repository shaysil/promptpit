// Who is calling (PLAN M2.7, SPEC §8.5, §6.12). Data routes and the GitHub proxy routes use these, never Better Auth's
// session objects directly. Server-only.
import { DataError } from '../../shared/domain/errors.ts'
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
  if (!found) return null
  return { userId: found.user.id, email: found.user.email, role: roleOf(found.user.role) }
}

/** The signed-in person, or `DataError('unauthenticated')` (401). */
export async function requireSession(request: Request, auth: Auth = getAuth()): Promise<SessionUser> {
  const me = await getSessionUser(request, auth)
  if (!me) throw new DataError('unauthenticated', 'Sign in first')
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
