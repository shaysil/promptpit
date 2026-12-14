// `DbBlobStore` (PLAN IM.24; IM-spec Constraints): the BlobStore on a Postgres `bytea` table, with its own upload and read
// routes (api/_data/routes/media-blob.ts). The shared contract suite runs against it through the real data router; the cases
// after it are the store's own: signatures, size and type refusals, the signed GET and the 24 h sweep.
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MEDIA_CACHE_CONTROL, mediaKey, thumbKey, uploadKey } from '../../shared/rules/media.ts'
import { mediaBlobRoutes } from '../_data/routes/media-blob.ts'
import { createRouter } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { mediaBlobs } from '../_db/schema.ts'
import { createTestDb } from '../_test/db.ts'
import { TEST_ORIGIN } from '../_test/request.ts'
import { buildUploadForm, describeBlobStoreContract } from './blob-store.contract.ts'
import { DbBlobStore } from './db-blob-store.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let clock = new Date('2026-12-09T12:00:00Z')
const SECRET = 'test-secret-test-secret-test-secret-0123456789'

// Built at module level: the contract suite asks for its store while the file is collected, before `beforeAll` ran.
const store = new DbBlobStore({ db: () => handle.db, secret: SECRET, pageSize: 2, now: () => clock })
const router = createRouter(mediaBlobRoutes({ db: () => handle.db, blobs: () => store } as unknown as RouteDeps), { allowedOrigins: () => [TEST_ORIGIN] })

beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})

/** The multipart bytes and header of a form, so that a request carries a plain buffer, as one read off a socket does. */
async function multipart(form: FormData): Promise<{ body: ArrayBuffer; contentType: string }> {
  const encoded = new Response(form)
  return { contentType: encoded.headers.get('content-type')!, body: await encoded.arrayBuffer() }
}

/** What the browser does with the ticket: a same-origin multipart POST to `url`. */
const post = async (target: { url: string; fields: Record<string, string> }, body: Uint8Array, overrides?: Record<string, string | null>, url = target.url) => {
  const { body: payload, contentType } = await multipart(buildUploadForm(target, body, overrides))
  return router(new Request(new URL(url, TEST_ORIGIN), { method: 'POST', headers: { origin: TEST_ORIGIN, 'content-type': contentType }, body: payload }))
}

const get = (url: string) => router(new Request(new URL(url, TEST_ORIGIN)))

const stateOf = async (key: string) => {
  const rows = await handle.db.select({ state: mediaBlobs.state }).from(mediaBlobs).where(sql`${mediaBlobs.key} = ${key}`)
  return rows[0]?.state
}

describeBlobStoreContract('DbBlobStore', () => ({
  store,
  post: async (target, body, overrides) => ({ status: (await post(target, body, overrides)).status }),
  stateOf,
  // Read through the route for what is served (`media/`, `thumbs/`). A staging key is never served; the header is the one constant
  // every object gets, so an existing one answers it.
  cacheControlOf: async (key) =>
    key.startsWith('uploads/')
      ? (await store.head(key)) ? MEDIA_CACHE_CONTROL : undefined
      : (await get(await store.signedGetUrl(key, clock))).headers.get('cache-control') ?? undefined,
  fullKey: (key) => key,
}))

describe('DbBlobStore uploads', () => {
  const bytes = (n: number) => new Uint8Array(n).fill(5)

  it('presigns a URL under /api/data/media/blob/ and fields with a signature over key, type, size and expiry', async () => {
    const key = uploadKey('sig-1')
    const t = await store.presignUpload({ key, mime: 'image/webp', maxBytes: 100 })
    // The signed values travel in the URL too, so the route can check them before it reads the body.
    const url = new URL(t.url, TEST_ORIGIN)
    expect(url.pathname).toBe(`/api/data/media/blob/${key}`)
    expect(Object.fromEntries(url.searchParams)).toEqual({ mime: 'image/webp', max: '100', exp: t.fields['X-Expires'], sig: t.fields['X-Signature'] })
    expect(t.fields.key).toBe(key)
    expect(t.fields['Content-Type']).toBe('image/webp')
    expect(t.fields['Cache-Control']).toBe(MEDIA_CACHE_CONTROL)
    expect(Object.values(t.fields).every((v) => typeof v === 'string')).toBe(true)
    // The same input at the same moment gives the same form; another key gives another signature.
    expect(await store.presignUpload({ key, mime: 'image/webp', maxBytes: 100 })).toEqual(t)
    expect((await store.presignUpload({ key: uploadKey('sig-2'), mime: 'image/webp', maxBytes: 100 })).fields['X-Signature'] === t.fields['X-Signature']).toBe(false)
  })

  it('answers 403 for a tampered signature, a raised size limit, a changed expiry and a signature made for another key', async () => {
    const key = uploadKey('tamper')
    const t = await store.presignUpload({ key, mime: 'image/webp', maxBytes: 10 })
    const sig = t.fields['X-Signature']!
    const flipped = sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A')
    expect((await post(t, bytes(5), { 'X-Signature': flipped })).status).toBe(403)
    expect((await post(t, bytes(5), { 'X-Signature': '' })).status).toBe(403)
    expect((await post(t, bytes(5), { 'X-Max-Bytes': '1000' })).status).toBe(403)
    expect((await post(t, bytes(5), { 'X-Expires': String(Number(t.fields['X-Expires']) + 3600) })).status).toBe(403)
    const other = await store.presignUpload({ key: uploadKey('tamper-other'), mime: 'image/webp', maxBytes: 10 })
    expect((await post(other, bytes(5), { 'X-Signature': sig })).status).toBe(403)
    expect(await store.head(key)).toBeNull()
    expect((await post(t, bytes(5))).status).toBe(204)
  })

  it('answers 403 after the expiry and for a form posted to another key', async () => {
    const t = await store.presignUpload({ key: uploadKey('exp'), mime: 'image/webp', maxBytes: 10 })
    expect((await post(t, bytes(5), undefined, `/api/data/media/blob/${uploadKey('exp-other')}`)).status).toBe(403)
    const was = clock
    try {
      clock = new Date(was.getTime() + 601_000)
      expect((await post(t, bytes(5))).status).toBe(403)
      clock = new Date(was.getTime() + 599_000)
      expect((await post(t, bytes(5))).status).toBe(204)
    } finally {
      clock = was
    }
  })

  it('answers 413 over the signed size and 400 for an empty file, image/svg+xml, another type and a missing field', async () => {
    const t = await store.presignUpload({ key: uploadKey('limits'), mime: 'image/webp', maxBytes: 10 })
    expect((await post(t, bytes(11))).status).toBe(413)
    expect((await post(t, bytes(0))).status).toBe(400)
    expect((await post(t, bytes(5), { 'Content-Type': 'image/svg+xml' })).status).toBe(400)
    expect((await post(t, bytes(5), { 'Content-Type': 'text/html' })).status).toBe(400)
    expect((await post(t, bytes(5), { key: null })).status).toBe(400)
    expect((await post(t, bytes(5), { 'X-Signature': null })).status).toBe(400)
    expect(await store.head(uploadKey('limits'))).toBeNull()
    // The same for a form that was never signed.
    const svg = { url: t.url, fields: { ...t.fields, 'Content-Type': 'image/svg+xml' } }
    expect((await post(svg, bytes(5))).status).toBe(400)
  })

  it('answers 413 for a body far over the largest image, without storing it', async () => {
    const t = await store.presignUpload({ key: uploadKey('huge'), mime: 'image/gif', maxBytes: 2 * 1_048_576 })
    expect((await post(t, bytes(3 * 1_048_576))).status).toBe(413)
    expect(await store.head(uploadKey('huge'))).toBeNull()
  })

  it('answers 413 at once for a declared length over the limit, and 400 for a body that is not a multipart form', async () => {
    const t = await store.presignUpload({ key: uploadKey('declared'), mime: 'image/gif', maxBytes: 100 })
    const headers = { origin: TEST_ORIGIN, 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(50 * 1_048_576) }
    expect((await router(new Request(new URL(t.url, TEST_ORIGIN), { method: 'POST', headers, body: 'x' }))).status).toBe(413)
    const plain = { origin: TEST_ORIGIN, 'content-type': 'application/json' }
    expect((await router(new Request(new URL(t.url, TEST_ORIGIN), { method: 'POST', headers: plain, body: '{}' }))).status).toBe(400)
    expect(await store.head(uploadKey('declared'))).toBeNull()
  })

  it('checks the URL before it reads the body: a bad or expired signature is answered with no body read, and a body is read only up to the signed size', async () => {
    const t = await store.presignUpload({ key: uploadKey('early'), mime: 'image/webp', maxBytes: 10 })
    let read = false
    const spy = (): ReadableStream<Uint8Array> =>
      new ReadableStream({
        pull(controller) {
          read = true
          controller.enqueue(new Uint8Array(10))
        },
      }, { highWaterMark: 0 })
    const send = (url: string) =>
      router(new Request(new URL(url, TEST_ORIGIN), { method: 'POST', headers: { origin: TEST_ORIGIN, 'content-type': 'multipart/form-data; boundary=x' }, body: spy(), duplex: 'half' } as RequestInit))
    const bad = new URL(t.url, TEST_ORIGIN)
    bad.searchParams.set('sig', 'AAAA')
    expect((await send(bad.pathname + bad.search)).status).toBe(403)
    expect(read).toBe(false)
    const noQuery = await send(t.url.split('?')[0]!)
    expect(noQuery.status).toBe(403)
    expect(read).toBe(false)
    const svg = new URL(t.url, TEST_ORIGIN)
    svg.searchParams.set('mime', 'image/svg+xml')
    expect((await send(svg.pathname + svg.search)).status).toBe(400)
    expect(read).toBe(false)
    // A signed size of 10 bytes: an endless body is stopped after 64 KiB of form allowance.
    const endless = await send(t.url)
    expect(endless.status).toBe(413)
    expect(read).toBe(true)
  })

  it('refuses a cross-origin POST (the data router checks Origin before the handler)', async () => {
    const t = await store.presignUpload({ key: uploadKey('origin'), mime: 'image/webp', maxBytes: 10 })
    const { body, contentType } = await multipart(buildUploadForm(t, bytes(5)))
    const res = await router(new Request(new URL(t.url, TEST_ORIGIN), { method: 'POST', headers: { origin: 'https://evil.test', 'content-type': contentType }, body }))
    expect(res.status).toBe(403)
    expect(await store.head(uploadKey('origin'))).toBeNull()
  })

  it('refuses a POST to a key under media/ or thumbs/, even with a form signed for it', async () => {
    const t = await store.presignUpload({ key: uploadKey('only'), mime: 'image/webp', maxBytes: 10 })
    for (const key of [mediaKey('only'), thumbKey('only')]) {
      // The signature is for uploads/only, so the key of the URL is not the signed one.
      expect((await post({ url: t.url.replace(uploadKey('only'), key), fields: { ...t.fields, key } }, bytes(5))).status).toBe(403)
      expect(await store.head(key)).toBeNull()
    }
  })
})

describe('DbBlobStore reads', () => {
  const key = mediaKey('read-1')
  const body = Uint8Array.from({ length: 40 }, (_, i) => i)

  it('serves the bytes at the signed URL with the stored type, the media cache header and nosniff', async () => {
    await store.put(key, body, 'image/webp', 'attached')
    const url = await store.signedGetUrl(key, clock)
    expect(url.startsWith(`/api/data/media/blob/${key}?`)).toBe(true)
    const res = await get(url)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toBe(MEDIA_CACHE_CONTROL)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-length')).toBe('40')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(body)
  })

  it('needs no session cookie: the signature is the capability, as with a signed S3 URL', async () => {
    const res = await get(await store.signedGetUrl(key, clock))
    expect(res.status).toBe(200)
  })

  it('answers 403 for a tampered or missing signature or expiry and for a signature made for another key', async () => {
    const url = new URL(await store.signedGetUrl(key, clock), TEST_ORIGIN)
    const sig = url.searchParams.get('sig')!
    const exp = url.searchParams.get('exp')!
    const path = url.pathname
    expect((await get(`${path}?exp=${exp}&sig=${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`)).status).toBe(403)
    expect((await get(`${path}?exp=${Number(exp) + 1}&sig=${sig}`)).status).toBe(403)
    expect((await get(`${path}?exp=${exp}`)).status).toBe(403)
    expect((await get(path)).status).toBe(403)
    expect((await get(`${path}?exp=abc&sig=${sig}`)).status).toBe(403)
    const other = new URL(await store.signedGetUrl(mediaKey('read-other'), clock), TEST_ORIGIN)
    expect((await get(`${path}?exp=${other.searchParams.get('exp')}&sig=${other.searchParams.get('sig')}`)).status).toBe(403)
  })

  it('answers 403 once the week is over and 404 for a signed key that holds nothing', async () => {
    const url = await store.signedGetUrl(key, clock)
    const was = clock
    try {
      clock = new Date('2026-12-14T00:00:01Z')
      expect((await get(url)).status).toBe(403)
    } finally {
      clock = was
    }
    expect((await get(await store.signedGetUrl(mediaKey('read-nothing'), clock))).status).toBe(404)
  })

  it('a URL signed on Wednesday still works on Sunday evening (the same-week rule)', async () => {
    const url = await store.signedGetUrl(key, new Date('2026-12-09T12:00:00Z'))
    const was = clock
    try {
      clock = new Date('2026-12-13T22:00:00Z')
      expect((await get(url)).status).toBe(200)
    } finally {
      clock = was
    }
  })

  it('never serves a key under uploads/, even with a correct signature', async () => {
    const key = uploadKey('read-staging')
    await store.put(key, body, 'image/webp', 'unattached')
    const url = new URL(await store.signedGetUrl(key, clock), TEST_ORIGIN)
    expect((await get(url.pathname + url.search)).status).toBe(404)
  })

  it('does not serve an upload under a path that is not a key shape', async () => {
    expect((await get('/api/data/media/blob/other/x')).status).toBeGreaterThanOrEqual(400)
    expect((await get('/api/data/media/blob/media')).status).toBe(404)
  })
})

describe('DbBlobStore sweep', () => {
  it('still gives a ticket when the sweep fails (an upload is never blocked by it)', async () => {
    const failing = new DbBlobStore({ db: () => ({ execute: () => Promise.reject(new TypeError('boom')) }) as unknown as typeof handle.db, secret: SECRET })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const t = await failing.presignUpload({ key: uploadKey('sweep-fails'), mime: 'image/webp', maxBytes: 10 })
      expect(t.fields.key).toBe(uploadKey('sweep-fails'))
      expect(log).toHaveBeenCalledWith('[api] blob sweep TypeError')
    } finally {
      log.mockRestore()
    }
  })

  it('presignUpload deletes unattached objects older than 24 h and keeps attached and younger ones', async () => {
    const old = mediaKey('sweep-old')
    const young = mediaKey('sweep-young')
    const attached = mediaKey('sweep-attached')
    for (const [key, state] of [[old, 'unattached'], [young, 'unattached'], [attached, 'attached']] as const) await store.put(key, new Uint8Array(3).fill(1), 'image/webp', state)
    await handle.db.execute(sql`update media_blobs set created_at = now() - interval '25 hours' where key in (${old}, ${attached})`)
    await handle.db.execute(sql`update media_blobs set created_at = now() - interval '23 hours' where key = ${young}`)
    await store.presignUpload({ key: uploadKey('sweep-new'), mime: 'image/webp', maxBytes: 10 })
    expect(await store.head(old)).toBeNull()
    expect(await store.head(young)).not.toBeNull()
    expect(await store.head(attached)).not.toBeNull()
  })
})
