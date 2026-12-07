// The one Vercel function for Better Auth. `vercel.json` rewrites /api/auth/:path* to /api/auth?__path=:path* (catch-all
// filenames like [...all].ts are undocumented outside Next.js; PLAN Notes 2026-12-07), and the handler rebuilds the
// original URL before Better Auth matches its routes. The dev bridge serves this same file for every /api/auth/** URL.
import { getAuth, trustedOriginsFor } from '../_auth/auth.ts'
import { createAuthHandler } from '../_auth/handler.ts'
import { getDb } from '../_db/client.ts'
import { serverEnv } from '../_lib/env.ts'

// The database and Better Auth are opened on the first request that needs them, not at import.
const handler = createAuthHandler({ auth: getAuth, db: getDb, trustedOrigins: () => trustedOriginsFor(serverEnv()) })

export const GET = handler
export const POST = handler
