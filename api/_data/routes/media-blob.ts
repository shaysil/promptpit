// The upload and read routes of the database blob store (PLAN IM.24, IM-spec Constraints). With `BLOB_STORE=db` the presigned
// upload URL and the signed read URL point here instead of at an S3 bucket. The HMAC in the form or the query is the
// capability (as an S3 signature is), so neither route reads the session. With any other store both answer 404. Server-only.
import { MEDIA_CACHE_CONTROL, MEDIA_LIMITS } from '../../../shared/rules/media.ts'
import { apiError } from '../../_lib/http.ts'
import { DbBlobStore } from '../../_lib/db-blob-store.ts'
import type { Route } from '../router.ts'
import { blobStoreOf } from './blobs.ts'
import type { RouteDeps } from './deps.ts'

/** The largest request body: the largest image plus room for the form fields and the multipart framing. */
const BODY_LIMIT = Math.max(MEDIA_LIMITS.gifMaxBytes, MEDIA_LIMITS.webpMaxBytes) + 64 * 1024

/** `uploads/<id>`, `media/<id>` or `thumbs/<id>.webp`: the only keys the store holds. */
const KEY = /^(?:uploads|media)\/[A-Za-z0-9-]+$|^thumbs\/[A-Za-z0-9-]+\.webp$/

/** The request body, or `undefined` when it is longer than `BODY_LIMIT` (stopped as soon as it is). */
async function readLimited(request: Request): Promise<Uint8Array | undefined> {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > BODY_LIMIT) return undefined
  if (!request.body) return new Uint8Array(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > BODY_LIMIT) {
      await reader.cancel().catch(() => {})
      return undefined
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

export function mediaBlobRoutes(deps: RouteDeps): Route[] {
  const store = blobStoreOf(deps)
  const dbStore = (): DbBlobStore | undefined => {
    const s = store()
    return s instanceof DbBlobStore ? s : undefined
  }
  const notFound = () => apiError('not_found', 'Not found', 404)

  return [
    {
      method: 'POST',
      path: '/media/blob/:prefix/:name',
      async handler({ request, params }) {
        const blobs = dbStore()
        if (!blobs) return notFound()
        const key = `${params.prefix}/${params.name}`
        if (!KEY.test(key)) return notFound()
        const body = await readLimited(request)
        if (!body) return apiError('invalid_input', 'The file is too large', 413)
        let form: FormData
        try {
          form = await new Response(body as Uint8Array<ArrayBuffer>, { headers: { 'content-type': request.headers.get('content-type') ?? '' } }).formData()
        } catch {
          return apiError('invalid_input', 'The upload form is not valid', 400)
        }
        const result = await blobs.receiveUpload(key, form)
        if (result.ok) return new Response(null, { status: 204 })
        return apiError(result.status === 403 ? 'forbidden' : 'invalid_input', result.message, result.status)
      },
    },
    {
      method: 'GET',
      path: '/media/blob/:prefix/:name',
      async handler({ params, url }) {
        const blobs = dbStore()
        if (!blobs) return notFound()
        const key = `${params.prefix}/${params.name}`
        if (!KEY.test(key)) return notFound()
        const result = await blobs.serve(key, url.searchParams.get('exp'), url.searchParams.get('sig'))
        if (!result.ok) return apiError(result.status === 403 ? 'forbidden' : 'not_found', result.message, result.status)
        return new Response(result.body as Uint8Array<ArrayBuffer>, {
          status: 200,
          headers: {
            'Content-Type': result.contentType,
            'Content-Length': String(result.body.byteLength),
            // The URL holds its own expiry and signature, so the bytes behind it never change: the same header S3 objects carry.
            'Cache-Control': MEDIA_CACHE_CONTROL,
            'X-Content-Type-Options': 'nosniff',
          },
        })
      },
    },
  ]
}
