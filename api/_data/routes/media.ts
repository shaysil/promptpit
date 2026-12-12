// Image routes (PLAN IM.9, IM-spec "Upload, check and read"). The browser sends the file straight to the bucket with the
// presigned POST from `/media/uploads`; the app server never carries the bytes. Reads answer a 302 to a signed bucket URL.
// Server-only.
import { z } from 'zod'
import { uploadRequestSchema, type MediaWire, type UploadTicketWire } from '../../../shared/data-api.ts'
import { requireMember } from '../../_auth/session.ts'
import { createBlobStore, type BlobStore } from '../../_lib/blob-store.ts'
import { ConfigError, serverEnv } from '../../_lib/env.ts'
import { json, parseBody, parseQuery } from '../../_lib/http.ts'
import { createMediaServer } from '../repos/media.ts'
import type { Route } from '../router.ts'
import type { RouteDeps } from './deps.ts'

const readQuerySchema = z.object({ v: z.literal('thumb').optional() })

/** What a browser may keep of a redirect: an hour, in that browser only (the signed URL itself is stable for a week). */
const REDIRECT_MAX_AGE = 3600

export function mediaRoutes(deps: RouteDeps): Route[] {
  const now = () => deps.now?.() ?? new Date()
  const member = (request: Request) => requireMember(request, deps.db(), deps.auth(), now())

  // The store of this server: the injected one (tests) or the one the environment names, built once. With no storage
  // configured the repository gets none: uploads answer `uploads_paused`, reads `not_found`, a discard only drops the row.
  let built: BlobStore | undefined
  const store = (): BlobStore | undefined => {
    if (deps.blobs) return deps.blobs()
    try {
      return (built ??= createBlobStore(deps.env?.() ?? serverEnv()))
    } catch (error) {
      if (error instanceof ConfigError) return undefined
      throw error
    }
  }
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
