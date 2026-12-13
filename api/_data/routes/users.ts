// People routes (PLAN M2.9, SPEC §6.8, §6.9). Registered before the post routes: `/users/by-handle/:handle` must win over
// `/users/:id/posts` for a handle like `posts`. Server-only.
import { profilePatchSchema } from '../../../shared/domain/schemas.ts'
import { requireMember } from '../../_auth/session.ts'
import { json, parseBody } from '../../_lib/http.ts'
import { createUsersServer } from '../repos/users.ts'
import type { Route } from '../router.ts'
import { blobStoreOf } from './blobs.ts'
import type { RouteDeps } from './deps.ts'

export function usersRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())
  const blobs = blobStoreOf(deps)
  const users = () => createUsersServer(deps.db(), { ...(deps.now ? { now: deps.now } : {}), blobs })

  return [
    {
      method: 'GET',
      path: '/users',
      async handler({ request }) {
        await member(request)
        return json(await users().list())
      },
    },
    {
      method: 'GET',
      path: '/users/by-handle/:handle',
      async handler({ request, params }) {
        await member(request)
        return json(await users().byHandle(params.handle!))
      },
    },
    {
      method: 'GET',
      path: '/users/:id',
      async handler({ request, params }) {
        await member(request)
        return json(await users().get(params.id!))
      },
    },
    {
      method: 'PATCH',
      path: '/users/:id',
      async handler({ request, params }) {
        const me = await member(request)
        const patch = await parseBody(request, profilePatchSchema)
        return json(await users().update(me, params.id!, patch))
      },
    },
  ]
}
