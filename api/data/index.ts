// The one entry for all data routes. The production server (server/index.ts) and the dev bridge both call it for every
// /api/data/** URL, with the original URL. The router still accepts the `/api/data?__path=:path*` shape of a platform
// that rewrites the path (it is tested, but nothing in production sends it).
import { trustedOriginsFor } from '../_auth/auth.ts'
import { serverEnv } from '../_lib/env.ts'
import { createRouter } from '../_data/router.ts'
import { dataRoutes } from '../_data/routes/index.ts'

const router = createRouter(dataRoutes, { allowedOrigins: () => trustedOriginsFor(serverEnv()) })

export const GET = router
export const HEAD = router
export const POST = router
export const PUT = router
export const PATCH = router
export const DELETE = router
