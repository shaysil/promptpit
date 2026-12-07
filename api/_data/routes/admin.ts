// Admin routes (PLAN M2.7, SPEC §6.12): the account list and the password reset. Every handler starts with
// `requireAdmin`; a member gets 403 and nothing changes. Server-only.
import { and, desc, eq, isNotNull } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import { adminPasswordBodySchema, type AccountSummary } from '../../../shared/data-api.ts'
import { account, profiles, user } from '../../_db/schema.ts'
import { json, parseBody } from '../../_lib/http.ts'
import { requireAdmin } from '../../_auth/session.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function adminRoutes(deps: RouteDeps): Route[] {
  return [
    {
      method: 'GET',
      path: '/admin/accounts',
      async handler({ request }) {
        await requireAdmin(request, deps.auth())
        // People with a password sign-in only: seed people have no account row.
        const rows = await deps
          .db()
          .select({ id: user.id, name: user.name, email: user.email, createdAt: user.createdAt, handle: profiles.handle })
          .from(user)
          .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, 'credential'), isNotNull(account.password)))
          .leftJoin(profiles, eq(profiles.userId, user.id)) // an account whose profile step failed still shows
          .orderBy(desc(user.createdAt), desc(user.id))
        const accounts: AccountSummary[] = rows.map((r) => ({
          userId: r.id,
          displayName: r.name,
          handle: r.handle,
          email: r.email,
          createdAt: r.createdAt.toISOString(),
        }))
        return json(accounts)
      },
    },
    {
      method: 'POST',
      path: '/admin/accounts/:userId/password',
      async handler({ request, params }) {
        const me = await requireAdmin(request, deps.auth())
        // Another admin may be reset; one's own password goes through change-password (current password required).
        if (params.userId === me.userId) {
          throw new DataError('forbidden', 'Use change password for your own account')
        }
        const { newPassword } = await parseBody(request, adminPasswordBodySchema)
        const userId = params.userId!
        const [target] = await deps
          .db()
          .select({ id: account.userId })
          .from(account)
          .where(and(eq(account.userId, userId), eq(account.providerId, 'credential'), isNotNull(account.password)))
        if (!target) throw new DataError('not_found', 'No account with a password')
        // The admin plugin checks the caller's role again from the session cookie in `headers`.
        const auth = deps.auth()
        await auth.api.setUserPassword({ body: { newPassword, userId }, headers: request.headers })
        await auth.api.revokeUserSessions({ body: { userId }, headers: request.headers })
        return json(null, { status: 204 })
      },
    },
  ]
}
