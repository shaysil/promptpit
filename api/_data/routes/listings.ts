// Listing routes (PLAN MK.6, MK-spec "Routes"): `GET listings/:id`, saves, ratings, reviews and uses. Every handler starts with
// `requireMember`; the acting person is the session's. The listing write (`PUT|DELETE posts/:id/listing`) is in routes/posts.ts.
// Server-only.
import { z } from 'zod'
import { LIMITS } from '../../../shared/domain/limits.ts'
import { ratingInputSchema, useInputSchema } from '../../../shared/market-api.ts'
import { RATE_MARKET } from '../../../shared/rules/market.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseBody, parseQuery } from '../../_lib/http.ts'
import { createMemoryLimiter } from '../../_lib/memory-rate.ts'
import { createListingEngagementServer } from '../repos/listing-engagement.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

const ratingsQuerySchema = z.strictObject({ cursor: z.string().min(1).max(LIMITS.cursorMax).optional() })

export function listingsRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  // One process: the use limit (60 a minute for each person) lives here, for as long as these routes do.
  const useLimiter = createMemoryLimiter({ max: RATE_MARKET.uses.max, windowMs: RATE_MARKET.uses.windowMin * 60_000 }, () => now().getTime())
  const engagement = () =>
    createListingEngagementServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}), useLimiter })

  return [
    {
      method: 'GET',
      path: '/listings/:id',
      async handler({ request, params }) {
        const me = await member(request)
        return json(await engagement().get(me, params.id!))
      },
    },
    {
      method: 'PUT',
      path: '/listings/:id/save',
      async handler({ request, params }) {
        const me = await member(request)
        return json(await engagement().save(me, params.id!))
      },
    },
    {
      method: 'DELETE',
      path: '/listings/:id/save',
      async handler({ request, params }) {
        const me = await member(request)
        return json(await engagement().unsave(me, params.id!))
      },
    },
    {
      method: 'PUT',
      path: '/listings/:id/rating',
      async handler({ request, params }) {
        const me = await member(request)
        const input = await parseBody(request, ratingInputSchema)
        return json(await engagement().rate(me, params.id!, input))
      },
    },
    {
      method: 'DELETE',
      path: '/listings/:id/rating',
      async handler({ request, params }) {
        const me = await member(request)
        return json(await engagement().unrate(me, params.id!))
      },
    },
    {
      method: 'GET',
      path: '/listings/:id/ratings',
      async handler({ request, params }) {
        const me = await member(request)
        const { cursor } = parseQuery(request, ratingsQuerySchema)
        return json(await engagement().ratings(me, params.id!, cursor))
      },
    },
    {
      method: 'DELETE',
      path: '/listings/:id/ratings/:userId',
      async handler({ request, params }) {
        const me = await member(request)
        await engagement().removeRating(me, params.id!, params.userId!)
        return json(null, { status: 204 })
      },
    },
    {
      method: 'POST',
      path: '/listings/:id/use',
      async handler({ request, params }) {
        const me = await member(request)
        const { via } = await parseBody(request, useInputSchema)
        await engagement().use(me, params.id!, via)
        return json(null, { status: 204 })
      },
    },
  ]
}
