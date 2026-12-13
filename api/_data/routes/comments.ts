// Comment routes (PLAN M2.8, SPEC §6.4.3, §6.12). Server-only.
import { commentInputSchema, commentsQueryParamsSchema } from '../../../shared/data-api.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseBody, parseQuery } from '../../_lib/http.ts'
import { createCommentsServer } from '../repos/comments.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function commentsRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const comments = () => createCommentsServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}) })

  return [
    {
      method: 'GET',
      path: '/posts/:id/comments',
      async handler({ request, params }) {
        await member(request)
        const { latest } = parseQuery(request, commentsQueryParamsSchema)
        return json(await comments().list(params.id!, latest))
      },
    },
    {
      method: 'POST',
      path: '/posts/:id/comments',
      async handler({ request, params }) {
        const me = await member(request)
        const { body } = await parseBody(request, commentInputSchema)
        return json(await comments().add(me, params.id!, body), { status: 201 })
      },
    },
    {
      method: 'PATCH',
      path: '/comments/:id',
      async handler({ request, params }) {
        const me = await member(request)
        const { body } = await parseBody(request, commentInputSchema)
        return json(await comments().edit(me, params.id!, body))
      },
    },
    {
      method: 'DELETE',
      path: '/comments/:id',
      async handler({ request, params }) {
        const me = await member(request)
        await comments().remove(me, params.id!)
        return json(null, { status: 204 })
      },
    },
  ]
}
