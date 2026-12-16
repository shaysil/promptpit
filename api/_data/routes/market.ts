// Market routes (MK-spec "Routes"): `GET market`, `market/tags` and `market/popular`. Stub until MK.7 fills it in; wired into
// `createDataRoutes` now so the later tasks only touch this file. Server-only.
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function marketRoutes(_deps: RouteDeps): Route[] {
  return []
}
