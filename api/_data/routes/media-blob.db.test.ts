// The upload flow on the database blob store (PLAN IM.24): ticket -> POST to this server -> complete (head, sniff, checked
// copy to media/<id>) -> read (302 to the signed URL, then the bytes) -> delete. The routes are the real ones; only the store differs from media.db.test.ts.
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DATA_ROUTES, type MediaWire, type UploadTicketWire } from '../../../shared/data-api.ts'
import { DB_STORE_TOTAL_CAP, MB, mediaKey, uploadKey } from '../../../shared/rules/media.ts'
import * as fx from '../../../shared/rules/__fixtures__/media/build.ts'
import { createBlobStore } from '../../_lib/blob-store.ts'
import { DbBlobStore } from '../../_lib/db-blob-store.ts'
import { createDb } from '../../_db/client.ts'
import { media, mediaBlobs } from '../../_db/schema.ts'
import { signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { MemoryBlobStore } from '../../_test/memory-blob-store.ts'
import { createTestApp, TEST_ORIGIN, type TestApp } from '../../_test/request.ts'
import { createRouter } from '../router.ts'
import { createDataRoutes } from './index.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let a: Person, b: Person
let store: DbBlobStore
let router: (request: Request) => Promise<Response>

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db)
  ;[a, b] = (await signUpCast(app, ['Owner Admin', 'Ben Reader'])) as [Person, Person]
  store = new DbBlobStore({ db: () => handle.db, secret: app.env.authSecret })
  router = createRouter(createDataRoutes({ db: () => handle.db, auth: () => app.auth, env: () => app.env, blobs: () => store }), { allowedOrigins: () => [TEST_ORIGIN] })
})
afterAll(async () => {
  await handle.drop()
})

const call = (p: Person | undefined, method: string, path: string, body?: unknown, to = router) =>
  to(
    new Request(new URL(path, TEST_ORIGIN), {
      method,
      headers: { ...(p ? { cookie: p.cookie } : {}), ...(method === 'GET' ? {} : { origin: TEST_ORIGIN, 'content-type': 'application/json' }) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
  )

/** What the browser does: the ticket's fields, then the file as the last part, POSTed to the URL the ticket names. */
async function send(t: UploadTicketWire, body: Uint8Array, to = router): Promise<Response> {
  const form = new FormData()
  for (const [name, value] of Object.entries(t.upload.fields)) form.append(name, value)
  form.append('file', new Blob([body as Uint8Array<ArrayBuffer>]))
  const encoded = new Response(form)
  return to(
    new Request(new URL(t.upload.url, TEST_ORIGIN), {
      method: 'POST',
      headers: { origin: TEST_ORIGIN, 'content-type': encoded.headers.get('content-type')! },
      body: await encoded.arrayBuffer(),
    }),
  )
}

describe('the upload flow on the database blob store', () => {
  it('uploads, completes, reads through the signed URL and deletes', async () => {
    const image = fx.webpVp8x(40, 30)
    const ticketRes = await call(a, 'POST', DATA_ROUTES.mediaUploads(), { kind: 'post', mime: 'image/webp', bytes: image.length, width: 40, height: 30 })
    expect(ticketRes.status).toBe(200)
    const ticket = ((await ticketRes.json()) as { data: UploadTicketWire }).data
    const id = ticket.mediaId
    expect(ticket.upload.url.startsWith(`/api/data/media/blob/${uploadKey(id)}?mime=image%2Fwebp&max=`)).toBe(true)

    expect((await send(ticket, image)).status).toBe(204)
    expect(await store.head(uploadKey(id))).toMatchObject({ bytes: image.length, contentType: 'image/webp' })

    const done = await call(a, 'POST', DATA_ROUTES.mediaComplete(id))
    expect(done.status, await done.clone().text()).toBe(200)
    expect(((await done.json()) as { data: MediaWire }).data).toMatchObject({ id, mime: 'image/webp', width: 40, height: 30, bytes: image.length })
    // The checked copy sits at media/<id>, unattached, byte for byte.
    expect(await store.read(mediaKey(id))).toEqual({ body: image, contentType: 'image/webp' })
    expect((await handle.db.select().from(mediaBlobs).where(eq(mediaBlobs.key, mediaKey(id))))[0]?.state).toBe('unattached')

    // The owner reads it through the 302; another member may not while it is unattached.
    const redirect = await call(a, 'GET', DATA_ROUTES.media(id))
    expect(redirect.status).toBe(302)
    const location = redirect.headers.get('location')!
    expect(location.startsWith(`/api/data/media/blob/${mediaKey(id)}?exp=`)).toBe(true)
    expect((await call(b, 'GET', DATA_ROUTES.media(id))).status).toBe(404)
    const bytes = await call(undefined, 'GET', location)
    expect(bytes.status).toBe(200)
    expect(new Uint8Array(await bytes.arrayBuffer())).toEqual(image)

    // Same week, same Location (the browser cache works).
    expect((await call(a, 'GET', DATA_ROUTES.media(id))).headers.get('location')).toBe(location)

    const removed = await call(a, 'DELETE', DATA_ROUTES.media(id))
    expect(removed.status).toBe(200)
    expect(await store.head(mediaKey(id))).toBeNull()
    expect(await store.head(uploadKey(id))).toBeNull()
    expect(await handle.db.select().from(media).where(eq(media.id, id))).toHaveLength(0)
  })

  it('refuses a file whose bytes are not the declared type, leaving no object and no row', async () => {
    const html = fx.riffHtml()
    const ticketRes = await call(a, 'POST', DATA_ROUTES.mediaUploads(), { kind: 'post', mime: 'image/webp', bytes: html.length, width: 40, height: 30 })
    const ticket = ((await ticketRes.json()) as { data: UploadTicketWire }).data
    expect((await send(ticket, html)).status).toBe(204)
    const done = await call(a, 'POST', DATA_ROUTES.mediaComplete(ticket.mediaId))
    expect(done.status).toBe(400)
    expect(await store.head(uploadKey(ticket.mediaId))).toBeNull()
    expect(await store.head(mediaKey(ticket.mediaId))).toBeNull()
    expect(await handle.db.select().from(media).where(eq(media.id, ticket.mediaId))).toHaveLength(0)
  })

  it('answers 404 on the blob routes when the server runs another store', async () => {
    const other = createRouter(createDataRoutes({ db: () => handle.db, auth: () => app.auth, env: () => app.env, blobs: () => app.blobs }), { allowedOrigins: () => [TEST_ORIGIN] })
    expect((await other(new Request(new URL(`/api/data/media/blob/${mediaKey('x')}?exp=1&sig=x`, TEST_ORIGIN)))).status).toBe(404)
  })
})

describe('the pools', () => {
  it('six uploads completed at the same moment all finish on an app pool of 5: the store has a pool of its own', async () => {
    // `complete` holds a transaction connection while it calls the store. With one shared pool, 5 of them would hold all 5
    // connections and wait for a sixth that never comes.
    const appDb = createDb(handle.url, { max: 5 })
    try {
      const own = createBlobStore({ ...app.env, blobStore: 'db', databaseUrl: handle.url })
      expect(own).toBeInstanceOf(DbBlobStore)
      const parallel = createRouter(createDataRoutes({ db: () => appDb.db, auth: () => app.auth, env: () => app.env, blobs: () => own }), { allowedOrigins: () => [TEST_ORIGIN] })
      const image = fx.webpVp8x(40, 30)
      const ids: string[] = []
      for (let i = 0; i < 6; i += 1) {
        const res = await call(a, 'POST', DATA_ROUTES.mediaUploads(), { kind: 'post', mime: 'image/webp', bytes: image.length, width: 40, height: 30 }, parallel)
        const ticket = ((await res.json()) as { data: UploadTicketWire }).data
        expect((await send(ticket, image, parallel)).status).toBe(204)
        ids.push(ticket.mediaId)
      }
      const started = Date.now()
      const done = await Promise.all(ids.map((id) => call(a, 'POST', DATA_ROUTES.mediaComplete(id), undefined, parallel)))
      expect(done.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200])
      // Far under the 10 s a connection may wait: nothing queued behind a full pool.
      expect(Date.now() - started).toBeLessThan(8000)
    } finally {
      await appDb.close()
    }
  })
})

describe('the shared cap of the database store', () => {
  it('pauses uploads at 350 MB of images, where the S3 store allows far more', async () => {
    await handle.db.insert(media).values({ id: 'big-1', ownerId: b.id, kind: 'post', mime: 'image/webp', width: 40, height: 30, bytes: 349 * MB, status: 'ready', thumb: 'none', isSeed: false })
    try {
      const ask = (to: typeof router) => call(a, 'POST', DATA_ROUTES.mediaUploads(), { kind: 'post', mime: 'image/webp', bytes: Math.floor(1.4 * MB), width: 40, height: 30 }, to)
      const paused = await ask(router)
      expect(paused.status).toBe(409)
      expect(((await paused.json()) as { error: { reason: string } }).error.reason).toBe('uploads_paused')
      const usage = await call(a, 'GET', '/api/data/media/cohort')
      expect(usage.status).toBe(200)
      expect(((await usage.json()) as { data: { cap: number } }).data.cap).toBe(DB_STORE_TOTAL_CAP)
      // The bucket store keeps the 4 GB cap.
      const bucket = createRouter(createDataRoutes({ db: () => handle.db, auth: () => app.auth, env: () => app.env, blobs: () => new MemoryBlobStore() }), { allowedOrigins: () => [TEST_ORIGIN] })
      expect((await ask(bucket)).status).toBe(200)
    } finally {
      await handle.db.delete(media).where(eq(media.id, 'big-1'))
    }
  })
})
