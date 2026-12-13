// Image routes (PLAN IM.9, IM-spec "Upload, check and read"). The browser sends the file straight to the bucket with the
// presigned POST from `/media/uploads`; the app server never carries the bytes. Reads answer a 302 to a signed bucket URL.
// Server-only.
import { z } from 'zod'
import { uploadRequestSchema, type MediaWire, type UploadTicketWire } from '../../../shared/data-api.ts'
import { requireAdmin, requireMember } from '../../_auth/session.ts'
import { json, parseBody, parseQuery } from '../../_lib/http.ts'
import { createMediaServer } from '../repos/media.ts'
import type { Route } from '../router.ts'
import { blobStoreOf } from './blobs.ts'
import type { RouteDeps } from './deps.ts'

const readQuerySchema = z.object({ v: z.literal('thumb').optional() })

/** What a browser may keep of a redirect: an hour, in that browser only (the signed URL itself is stable for a week). */
const REDIRECT_MAX_AGE = 3600

export function mediaRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())

  const store = blobStoreOf(deps)
  const media = () => createMediaServer(deps.db(), store(), deps.now ? { now: deps.now } : {})

  return [
    {
      method: 'POST',
      path: '/media/uploads',
      async handler({ request }) {
        const me = await member(request)
        const input = await parseBody(request, uploadRequestSchema)
        const ticket: UploadTicketWire = await media().requestUpload(me, input)
        return json(ticket)
      },
    },
    {
      // Before `/media/:id`: the router takes the first match, and `usage` is not an id.
      method: 'GET',
      path: '/media/usage',
      async handler({ request }) {
        const me = await member(request)
        return json(await media().usage(me))
      },
    },
    {
      // Admins only (Settings → Accounts shows the shared totals). Before `/media/:id` for the same reason as `usage`.
      method: 'GET',
      path: '/media/cohort',
      async handler({ request }) {
        await requireAdmin(request, deps.auth())
        return json(await media().cohort())
      },
    },
    {
      method: 'POST',
      path: '/media/:id/complete',
      async handler({ request, params }) {
        const me = await member(request)
        const checked: MediaWire = await media().complete(me, params.id!)
        return json(checked)
      },
    },
    {
      method: 'GET',
      path: '/media/:id',
      async handler({ request, params }) {
        const me = await member(request)
        const { v } = parseQuery(request, readQuerySchema)
        const repo = media()
        const key = await repo.readKey(me, params.id!, v)
        const location = await repo.signedUrl(key)
        return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': `private, max-age=${REDIRECT_MAX_AGE}` } })
      },
    },
    {
      method: 'DELETE',
      path: '/media/:id',
      async handler({ request, params }) {
        const me = await member(request)
        await media().remove(me, params.id!)
        return json({ ok: true })
      },
    },
  ]
}
