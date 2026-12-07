// Alert preference routes (PLAN M2.9, SPEC §6.11): only ever the caller's own. Server-only.
import { alertPrefsPatchSchema } from '../../../shared/data-api.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseBody } from '../../_lib/http.ts'
import { createPrefsServer } from '../repos/prefs.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function prefsRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const prefs = () => createPrefsServer(deps.db())

  return [
    {
      method: 'GET',
      path: '/prefs/alerts',
      async handler({ request }) {
        const me = await member(request)
        return json(await prefs().get(me))
      },
    },
    {
      method: 'PATCH',
      path: '/prefs/alerts',
      async handler({ request }) {
        const me = await member(request)
        const patch = await parseBody(request, alertPrefsPatchSchema)
        return json(await prefs().update(me, patch))
      },
    },
  ]
}
