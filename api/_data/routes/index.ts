import { getAuth } from '../../_auth/auth.ts'
import { getDb } from '../../_db/client.ts'
import type { Route } from '../router.ts'
import { adminRoutes } from './admin.ts'
import { commentsRoutes } from './comments.ts'
import type { RouteDeps } from './deps.ts'
import { likesRoutes } from './likes.ts'
import { meRoutes } from './me.ts'
import { postsRoutes } from './posts.ts'

/** Every data route for `deps`. M2.9 and M2.12 append theirs (register `/users/by-handle/:handle` before `/users/:id/posts`). */
export function createDataRoutes(deps: RouteDeps): Route[] {
  return [...meRoutes(deps), ...adminRoutes(deps), ...postsRoutes(deps), ...commentsRoutes(deps), ...likesRoutes(deps)]
}

/** The production routes: the database and Better Auth are opened on the first request, not at import. */
export const dataRoutes: Route[] = createDataRoutes({ db: getDb, auth: getAuth })
