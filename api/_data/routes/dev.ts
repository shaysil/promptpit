// The dev routes (PLAN M2.12, SPEC §6.11, §8.5): POST /dev/act-as, /dev/simulate and /dev/reset, the demo tools. They
// would let anyone tamper with real people's data, so each one answers 404, exactly like an unknown path, unless the
// server runs locally against a local database (`serverEnv().devTools`). That check comes before the session check, so
// a deployed server says nothing more to an admin than to a stranger. Every other method is registered too, so that
// while the tools are off it gets the same 404 rather than the router's 405 with `Allow: POST`. Server-only.
import { actAsBodySchema, simulateBodySchema, type ResetResult, type SimulateResult } from '../../../shared/data-api.ts'
import { requireMember, requireSession } from '../../_auth/session.ts'
import { serverEnv } from '../../_lib/env.ts'
import { apiError, json, parseBody } from '../../_lib/http.ts'
import { createDemoServer } from '../repos/demo.ts'
import type { Method, Route, RouteCtx } from '../router.ts'
import { blobStoreOf } from './blobs.ts'
import type { RouteDeps } from './deps.ts'

export function devRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const enabled = () => (deps.env?.() ?? serverEnv()).devTools
  const demo = () => createDemoServer(deps.db(), { auth: deps.auth(), now, blobs: blobStoreOf(deps), ...(deps.hub ? { hub: deps.hub } : {}) })
  /** The 404 gate around every handler. */
  const devOnly =
    (handler: (ctx: RouteCtx) => Promise<Response>) =>
    async (ctx: RouteCtx): Promise<Response> =>
      enabled() ? handler(ctx) : apiError('not_found', 'Not found', 404)

  const posts: Route[] = [
    {
      method: 'POST',
      path: '/dev/act-as',
      handler: devOnly(async ({ request }) => {
        await requireSession(request, deps.auth())
        const { userId } = await parseBody(request, actAsBodySchema)
        const headers = await demo().actAs(userId)
        headers.set('Content-Type', 'application/json; charset=utf-8')
        return new Response(null, { status: 204, headers })
      }),
    },
    {
      method: 'POST',
      path: '/dev/simulate',
      handler: devOnly(async ({ request }) => {
        const me = await requireMember(request, deps.db(), deps.auth(), now())
        const { targetUserId } = await parseBody(request, simulateBodySchema)
        const result: SimulateResult = { actions: await demo().simulate(targetUserId ?? me.userId) }
        return json(result)
      }),
    },
    {
      method: 'POST',
      path: '/dev/reset',
      handler: devOnly(async ({ request }) => {
        await requireSession(request, deps.auth())
        const result: ResetResult = { inserted: await demo().reset() }
        return json(result)
      }),
    },
  ]
  /** While on, another method is what the router would answer: 405 with `Allow: POST`. */
  const others: Method[] = ['GET', 'PUT', 'PATCH', 'DELETE']
  const notAllowed = devOnly(async () => {
    const response = apiError('not_found', 'Method not allowed', 405)
    response.headers.set('Allow', 'POST')
    return response
  })
  return posts.flatMap((route) => [route, ...others.map((method): Route => ({ method, path: route.path, handler: notAllowed }))])
}
