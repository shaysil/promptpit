// The one Vercel function for all data routes. `vercel.json` rewrites /api/data/:path* to /api/data?__path=:path*
// (catch-all filenames like [...path].ts are undocumented outside Next.js; PLAN Notes 2026-12-07). The dev bridge
// serves this same file for every /api/data/** URL.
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
