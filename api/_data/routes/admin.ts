// Admin routes (PLAN M2.7, MS.2, SPEC §6.12): the account list, the password reset and Block / Unblock. Every handler
// starts with `requireAdmin`; a member gets 403 and nothing changes. Server-only.
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { DataError } from '../../../shared/domain/errors.ts'
import { SOCIAL_PROVIDERS } from '../../../shared/domain/social.ts'
import { adminPasswordBodySchema, type AccountSummary } from '../../../shared/data-api.ts'
import { account, profiles, user } from '../../_db/schema.ts'
import { json, parseBody } from '../../_lib/http.ts'
import { requireAdmin } from '../../_auth/session.ts'
import { WS_CLOSE } from '../../../shared/rules/realtime.ts'
import { publisherOf } from '../../_realtime/publisher.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function adminRoutes(deps: RouteDeps): Route[] {
  /** 404 unless `userId` is a real account: someone with a way to sign in (seed people have none). */
  async function requireAccount(userId: string): Promise<void> {
    const [row] = await deps.db().select({ id: account.id }).from(account).where(eq(account.userId, userId)).limit(1)
    if (!row) throw new DataError('not_found', 'No such account')
  }

  return [
    {
      method: 'GET',
      path: '/admin/accounts',
      async handler({ request }) {
        await requireAdmin(request, deps.auth())
        // One row per person with a way to sign in, whatever the way: seed people have no account row.
        const rows = await deps
          .db()
          .select({
            id: user.id,
            name: user.name,
            email: user.email,
            createdAt: user.createdAt,
            banned: user.banned,
            handle: profiles.handle,
            hasPassword: sql<boolean>`bool_or(${account.providerId} = 'credential' and ${account.password} is not null)`,
          })
          .from(user)
          .innerJoin(account, eq(account.userId, user.id))
          .leftJoin(profiles, eq(profiles.userId, user.id)) // an account whose profile step failed still shows
          .groupBy(user.id, profiles.handle)
          .orderBy(desc(user.createdAt), desc(user.id))
        const accounts: AccountSummary[] = rows.map((r) => ({
          userId: r.id,
          displayName: r.name,
          handle: r.handle,
          email: r.email,
          createdAt: r.createdAt.toISOString(),
          hasPassword: r.hasPassword,
          blocked: r.banned === true,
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
        const endSessions = () => auth.api.revokeUserSessions({ body: { userId }, headers: request.headers })
        // A reset also disconnects GitHub and Google, so a wrong or hostile connection is undone. The order matters:
        // with no session nothing new can be connected (the library checks that when the provider returns), and the
        // second round ends a session that a provider sign-in opened before its row was gone.
        await endSessions()
        // The password has changed and the sessions are gone: the live connections close now, so a later step that fails leaves none open.
        publisherOf(deps).closeUser(userId, WS_CLOSE.sessionEnded)
        // Together: a verified email would let a provider with that address link itself back at its next sign-in
        // (the owner connects again from Settings instead). A provider sign-in already in flight, past its own lookups,
        // can still write the link or the flag back within milliseconds; that race is accepted.
        await deps.db().transaction(async (tx) => {
          await tx.delete(account).where(and(eq(account.userId, userId), inArray(account.providerId, [...SOCIAL_PROVIDERS])))
          // An admin's role rests on the verified email (SEC.1), so it goes with it.
          await tx.update(user).set({ emailVerified: false, role: 'user' }).where(eq(user.id, userId))
        })
        await endSessions()
        // Once more, for a connection that a provider sign-in opened in between (RC.9).
        publisherOf(deps).closeUser(userId, WS_CLOSE.sessionEnded)
        return json(null, { status: 204 })
      },
    },
    {
      method: 'POST',
      path: '/admin/accounts/:userId/block',
      async handler({ request, params }) {
        const me = await requireAdmin(request, deps.auth())
        const userId = params.userId!
        if (userId === me.userId) throw new DataError('forbidden', 'You cannot block your own account')
        await requireAccount(userId)
        // The library's ban: no end date, and it deletes the person's sessions.
        await deps.auth().api.banUser({ body: { userId }, headers: request.headers })
        publisherOf(deps).closeUser(userId, WS_CLOSE.blocked)
        return json(null, { status: 204 })
      },
    },
    {
      method: 'POST',
      path: '/admin/accounts/:userId/unblock',
      async handler({ request, params }) {
        await requireAdmin(request, deps.auth())
        const userId = params.userId!
        await requireAccount(userId)
        const auth = deps.auth()
        // A sign-in that raced the block can leave a session behind, which unbanning would bring back to life, so those
        // go first. Only a blocked account has any to end: anyone else (the admin too) stays signed in.
        const [target] = await deps.db().select({ banned: user.banned }).from(user).where(eq(user.id, userId))
        if (target?.banned) await auth.api.revokeUserSessions({ body: { userId }, headers: request.headers })
        await auth.api.unbanUser({ body: { userId }, headers: request.headers })
        return json(null, { status: 204 })
      },
    },
  ]
}
