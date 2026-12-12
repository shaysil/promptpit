// GET /me and POST /me/onboarding (PLAN M2.7, SPEC §6.2). Server-only.
import { z } from 'zod'
import { profilePatchSchema } from '../../../shared/domain/schemas.ts'
import { serverEnv } from '../../_lib/env.ts'
import { json, InvalidInputError, parseBody } from '../../_lib/http.ts'
import { requireSession } from '../../_auth/session.ts'
import { getSessionInfo, updateProfile } from '../repos/profile.ts'
import type { Route } from '../router.ts'
import { blobStoreOf } from './blobs.ts'
import type { RouteDeps } from './deps.ts'

/** Onboarding is a profile patch whose handle is required (the person confirms or edits the generated one). */
const onboardingSchema = profilePatchSchema.pipe(
  z.custom<z.infer<typeof profilePatchSchema>>((patch) => (patch as { handle?: unknown }).handle !== undefined, {
    message: 'handle is required',
  }),
)

export function meRoutes(deps: RouteDeps): Route[] {
  const blobs = blobStoreOf(deps)
  const now = () => deps.now?.() ?? new Date()
  /** The session info plus whether the demo tools work here (SPEC §6.11), so the client shows them only then. */
  const info = async (userId: string) => ({
    ...(await getSessionInfo(deps.db(), userId, now())),
    devTools: (deps.env?.() ?? serverEnv()).devTools,
  })
  return [
    {
      method: 'GET',
      path: '/me',
      async handler({ request }) {
        const me = await requireSession(request, deps.auth())
        return json(await info(me.userId))
      },
    },
    {
      method: 'POST',
      path: '/me/onboarding',
      async handler({ request }) {
        const me = await requireSession(request, deps.auth())
        const patch = await parseBody(request, onboardingSchema)
        if (patch.handle === undefined) throw new InvalidInputError('handle is required')
        const db = deps.db()
        await getSessionInfo(db, me.userId, now()) // creates a missing profile first
        await updateProfile(db, me.userId, patch, { onboard: true, now: now(), blobs })
        return json(await info(me.userId))
      },
    },
  ]
}

