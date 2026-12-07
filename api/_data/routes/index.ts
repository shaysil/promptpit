import { getAuth } from '../../_auth/auth.ts'
import { getDb } from '../../_db/client.ts'
import type { Route } from '../router.ts'
import { adminRoutes } from './admin.ts'
import type { RouteDeps } from './deps.ts'
import { meRoutes } from './me.ts'

/** Every data route for `deps`. M2.8, M2.9 and M2.12 append theirs. */
export function createDataRoutes(deps: RouteDeps): Route[] {
  return [...meRoutes(deps), ...adminRoutes(deps)]
}

/** The production routes: the database and Better Auth are opened on the first request, not at import. */
export const dataRoutes: Route[] = createDataRoutes({ db: getDb, auth: getAuth })
