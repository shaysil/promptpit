// Market routes (PLAN MK.7, MK-spec "Routes"): `GET market`, `GET market/tags` and `GET market/popular`. Every handler starts with
// `requireMember`. The writes (listing, save, rating, use) are in routes/listings.ts and routes/posts.ts. Server-only.
import { z } from 'zod'
import { CONTROL_CHARS } from '../../../shared/domain/schemas.ts'
import { marketQuerySchema } from '../../../shared/market-api.ts'
import { MARKET } from '../../../shared/rules/market.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseQuery } from '../../_lib/http.ts'
import { createMarketServer } from '../repos/market.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

/** `?prefix=` of the tag suggestions: what was typed so far (a tag is at most 24 characters; a longer one matches nothing). */
const tagsQuerySchema = z.strictObject({ prefix: z
    .string()
    .max(MARKET.tagMax * 4)
    .refine((v) => !CONTROL_CHARS.test(v), { message: 'invalid_prefix' }) // U+0000 would be a Postgres error (22021), not a 400
    .default('') })

export function marketRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const market = () => createMarketServer(deps.db(), deps.now ? { now: deps.now } : {})

  return [
    {
      method: 'GET',
      path: '/market',
      async handler({ request }) {
        const me = await member(request)
        return json(await market().search(me, parseQuery(request, marketQuerySchema)))
      },
    },
    {
      method: 'GET',
      path: '/market/tags',
      async handler({ request }) {
        await member(request)
        const { prefix } = parseQuery(request, tagsQuerySchema)
        return json(await market().tags(prefix))
      },
    },
    {
      method: 'GET',
      path: '/market/popular',
      async handler({ request }) {
        const me = await member(request)
        return json(await market().popular(me))
      },
    },
  ]
}
