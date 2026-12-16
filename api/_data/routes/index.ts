import { getAuth } from '../../_auth/auth.ts'
import { getDb } from '../../_db/client.ts'
import { liveHub } from '../../_realtime/loaders.ts'
import { embedCheckRoutes } from '../../_proxy/embed-check.ts'
import { githubCodeRoutes } from '../../_proxy/github-code.ts'
import { githubRepoRoutes } from '../../_proxy/github-repo.ts'
import { linkPreviewRoutes } from '../../_proxy/link-preview.ts'
import type { Route } from '../router.ts'
import { adminRoutes } from './admin.ts'
import { chatRoutes } from './chat.ts'
import { commentsRoutes } from './comments.ts'
import type { RouteDeps } from './deps.ts'
import { devRoutes } from './dev.ts'
import { friendsRoutes } from './friends.ts'
import { healthRoutes } from './health.ts'
import { likesRoutes } from './likes.ts'
import { listingsRoutes } from './listings.ts'
import { marketRoutes } from './market.ts'
import { mediaBlobRoutes } from './media-blob.ts'
import { mediaRoutes } from './media.ts'
import { meRoutes } from './me.ts'
import { notificationsRoutes } from './notifications.ts'
import { postsRoutes } from './posts.ts'
import { prefsRoutes } from './prefs.ts'
import { usersRoutes } from './users.ts'

/** Every data route for `deps`. The health check comes first (it needs no deps); the dev routes (404 unless `devTools`) last. `usersRoutes` stays before `postsRoutes` (by-handle first). */
export function createDataRoutes(deps: RouteDeps): Route[] {
  return [
    ...healthRoutes(),
    ...meRoutes(deps),
    ...adminRoutes(deps),
    ...usersRoutes(deps),
    ...friendsRoutes(deps),
    ...notificationsRoutes(deps),
    ...prefsRoutes(deps),
    ...postsRoutes(deps),
    ...commentsRoutes(deps),
    ...likesRoutes(deps),
    ...listingsRoutes(deps),
    ...marketRoutes(deps),
    ...chatRoutes(deps),
    ...mediaRoutes(deps),
    ...mediaBlobRoutes(deps),
    // Proxy routes (PLAN M6): session-gated GETs that fetch outside sites.
    ...embedCheckRoutes(deps),
    ...devRoutes(deps),
    ...githubRepoRoutes(deps),
    ...githubCodeRoutes(deps),
    ...linkPreviewRoutes(deps),
  ]
}

/** The production routes: the database and Better Auth are opened on the first request, not at import. `liveHub` is the one hub of the process (RC.9): writes publish through it after their commit. */
export const dataRoutes: Route[] = createDataRoutes({ db: getDb, auth: getAuth, hub: liveHub })
