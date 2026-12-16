// Like routes (PLAN M2.8, SPEC §6.7). PUT and DELETE are idempotent. Server-only.
import { type LikeResult, type LikeState, likeBodySchema } from '../../../shared/data-api.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseOptionalBody } from '../../_lib/http.ts'
import { createLikesServer } from '../repos/likes.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function likesRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const likes = () => createLikesServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}) })

  return [
    {
      method: 'GET',
      path: '/posts/:id/like',
      async handler({ request, params }) {
        const me = await member(request)
        const state: LikeState = await likes().hasLiked(me, params.id!)
        return json(state)
      },
    },
    {
      method: 'PUT',
      path: '/posts/:id/like',
      async handler({ request, params }) {
        const me = await member(request)
        const { reaction } = await parseOptionalBody(request, likeBodySchema, {}, 1_000)
        const result: LikeResult = { liked: true, ...(await likes().like(me, params.id!, reaction)) }
        return json(result)
      },
    },
    {
      method: 'DELETE',
      path: '/posts/:id/like',
      async handler({ request, params }) {
        const me = await member(request)
        const result: LikeResult = { liked: false, likeCount: await likes().unlike(me, params.id!) }
        return json(result)
      },
    },
    {
      method: 'GET',
      path: '/posts/:id/likers',
      async handler({ request, params }) {
        await member(request)
        return json(await likes().likers(params.id!))
      },
    },
  ]
}
