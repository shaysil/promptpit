// The one entry for Better Auth. The production server (server/index.ts) and the dev bridge both call it for every
// /api/auth/** URL, with the original URL. The handler still accepts the `/api/auth?__path=:path*` shape of a platform
// that rewrites the path (it is tested, but nothing in production sends it), and rebuilds the original URL before
// Better Auth matches its routes.
import { getAuth, trustedOriginsFor } from '../_auth/auth.ts'
import { createAuthHandler } from '../_auth/handler.ts'
import { getDb } from '../_db/client.ts'
import { liveHub } from '../_realtime/loaders.ts'
import { serverEnv } from '../_lib/env.ts'

// The database and Better Auth are opened on the first request that needs them, not at import.
const handler = createAuthHandler({ auth: getAuth, db: getDb, trustedOrigins: () => trustedOriginsFor(serverEnv()), hub: liveHub })

export const GET = handler
export const POST = handler
