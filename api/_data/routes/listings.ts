// Listing routes (MK-spec "Routes"): saves, ratings, uses and `GET listings/:id`. Stub until MK.6 fills it in; wired into
// `createDataRoutes` now so the later tasks only touch this file. Server-only.
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function listingsRoutes(_deps: RouteDeps): Route[] {
  return []
}
