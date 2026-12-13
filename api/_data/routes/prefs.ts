// Alert preference and privacy routes (PLAN M2.9, RC.7, SPEC §6.11): only ever the caller's own. Server-only.
import { privacyPrefsSchema } from '../../../shared/chat-api.ts'
import { alertPrefsPatchSchema } from '../../../shared/data-api.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseBody } from '../../_lib/http.ts'
import { createPrefsServer } from '../repos/prefs.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

export function prefsRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const prefs = () => createPrefsServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), ...(deps.hub ? { hub: deps.hub } : {}) })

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
    {
      method: 'GET',
      path: '/prefs/privacy',
      async handler({ request }) {
        const me = await member(request)
        return json(await prefs().getPrivacy(me))
      },
    },
    {
      method: 'PUT',
      path: '/prefs/privacy',
      async handler({ request }) {
        const me = await member(request)
        const { showOnline } = await parseBody(request, privacyPrefsSchema)
        return json(await prefs().setPrivacy(me, showOnline))
      },
    },
  ]
}
