// Alert routes (PLAN M2.9, SPEC §6.10): only ever the caller's own. Server-only.
import { notificationsQueryParamsSchema, type UnreadCount } from '../../../shared/data-api.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseQuery } from '../../_lib/http.ts'
import { createNotificationsServer } from '../repos/notifications.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function notificationsRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const alerts = () => createNotificationsServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}) })

  return [
    {
      method: 'GET',
      path: '/notifications',
      async handler({ request }) {
        const me = await member(request)
        const { limit } = parseQuery(request, notificationsQueryParamsSchema)
        return json(await alerts().list(me, limit))
      },
    },
    {
      method: 'GET',
      path: '/notifications/unread-count',
      async handler({ request }) {
        const me = await member(request)
        const result: UnreadCount = { count: await alerts().unreadCount(me) }
        return json(result)
      },
    },
    {
      method: 'POST',
      path: '/notifications/:id/read',
      async handler({ request, params }) {
        const me = await member(request)
        await alerts().markRead(me, params.id!)
        return json(null, { status: 204 })
      },
    },
    {
      method: 'POST',
      path: '/notifications/read-all',
      async handler({ request }) {
        const me = await member(request)
        await alerts().markAllRead(me)
        return json(null, { status: 204 })
      },
    },
  ]
}
