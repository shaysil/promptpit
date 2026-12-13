// Friend routes (PLAN M2.9, SPEC §6.8). The acting person is the session's, never the input's. Server-only.
import { friendRequestInputSchema, suggestionsQueryParamsSchema } from '../../../shared/data-api.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseBody, parseQuery } from '../../_lib/http.ts'
import { createFriendsServer } from '../repos/friends.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function friendsRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const friends = () => createFriendsServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}) })
  const done = () => json(null, { status: 204 })

  return [
    {
      method: 'GET',
      path: '/users/:id/friends',
      async handler({ request, params }) {
        await member(request)
        return json(await friends().friendsOf(params.id!))
      },
    },
    {
      method: 'GET',
      path: '/users/:id/friend-ids',
      async handler({ request, params }) {
        await member(request)
        return json(await friends().friendIds(params.id!))
      },
    },
    {
      method: 'GET',
      path: '/friends/state/:otherId',
      async handler({ request, params }) {
        const me = await member(request)
        return json(await friends().state(me, params.otherId!))
      },
    },
    {
      method: 'POST',
      path: '/friends/requests',
      async handler({ request }) {
        const me = await member(request)
        const { toId } = await parseBody(request, friendRequestInputSchema)
        return json(await friends().send(me, toId))
      },
    },
    {
      method: 'DELETE',
      path: '/friends/requests/to/:toId',
      async handler({ request, params }) {
        const me = await member(request)
        await friends().cancel(me, params.toId!)
        return done()
      },
    },
    {
      method: 'POST',
      path: '/friends/requests/:id/accept',
      async handler({ request, params }) {
        const me = await member(request)
        await friends().accept(me, params.id!)
        return done()
      },
    },
    {
      method: 'POST',
      path: '/friends/requests/:id/decline',
      async handler({ request, params }) {
        const me = await member(request)
        await friends().decline(me, params.id!)
        return done()
      },
    },
    {
      method: 'DELETE',
      path: '/friends/:otherId',
      async handler({ request, params }) {
        const me = await member(request)
        await friends().unfriend(me, params.otherId!)
        return done()
      },
    },
    {
      method: 'GET',
      path: '/friends/incoming',
      async handler({ request }) {
        const me = await member(request)
        return json(await friends().incoming(me))
      },
    },
    {
      method: 'GET',
      path: '/friends/suggestions',
      async handler({ request }) {
        const me = await member(request)
        const { limit } = parseQuery(request, suggestionsQueryParamsSchema)
        return json(await friends().suggestions(me, limit))
      },
    },
  ]
}
