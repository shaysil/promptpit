// The upload flow on the database blob store (PLAN IM.24): ticket -> POST to this server -> complete (head, sniff, checked
// copy to media/<id>) -> read (302 to the signed URL, then the bytes) -> delete. The routes are the real ones; only the store differs from media.db.test.ts.
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DATA_ROUTES, type MediaWire, type UploadTicketWire } from '../../../shared/data-api.ts'
import { mediaKey, uploadKey } from '../../../shared/rules/media.ts'
import * as fx from '../../../shared/rules/__fixtures__/media/build.ts'
import { DbBlobStore } from '../../_lib/db-blob-store.ts'
import { media, mediaBlobs } from '../../_db/schema.ts'
import { signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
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

const call = (p: Person | undefined, method: string, path: string, body?: unknown) =>
  router(
    new Request(new URL(path, TEST_ORIGIN), {
      method,
      headers: { ...(p ? { cookie: p.cookie } : {}), ...(method === 'GET' ? {} : { origin: TEST_ORIGIN, 'content-type': 'application/json' }) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
  )

/** What the browser does: the ticket's fields, then the file as the last part, POSTed to the URL the ticket names. */
async function send(t: UploadTicketWire, body: Uint8Array): Promise<Response> {
  const form = new FormData()
  for (const [name, value] of Object.entries(t.upload.fields)) form.append(name, value)
  form.append('file', new Blob([body as Uint8Array<ArrayBuffer>]))
  const encoded = new Response(form)
  return router(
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
    expect(ticket.upload.url).toBe(`/api/data/media/blob/${uploadKey(id)}`)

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
