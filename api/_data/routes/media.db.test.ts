// The image routes (PLAN IM.9, IM-spec "Upload, check and read"): tickets, the checks after the upload, signed-URL reads,
// discards, the quota and the shared caps. The bucket is a MemoryBlobStore, which applies the same presigned-POST policy as
// S3 (size range, exact Content-Type, exact tagging, exact key); the live refusal by S3 is `s3.s3.test.ts`'s (IM.7).
import { eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_ROUTES, type MediaWire, type UploadRequest, type UploadTicketWire } from '../../../shared/data-api.ts'
import { MB, MEDIA_LIMITS, mediaKey, thumbKey, uploadKey } from '../../../shared/rules/media.ts'
import * as fx from '../../../shared/rules/__fixtures__/media/build.ts'
import type { Tx } from '../../_db/client.ts'
import { media, mediaUploads } from '../../_db/schema.ts'
import { clearContent, client, signUpCast, type Person, type Reply } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { createTestApp, testEnv, type TestApp } from '../../_test/request.ts'
import { createDataRoutes } from './index.ts'
import { createRouter } from '../router.ts'
import { nextThumbState, RATE_UPLOADS, THUMB_FIRST_CHECK_MS } from '../repos/media.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let a: Person, b: Person, c: Person
let as: (p: Person) => ReturnType<typeof client>
/** The clock of the app under test. The real time unless a test moves it. */
let clock: () => Date = () => new Date()

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db, { now: () => clock() })
  ;[a, b, c] = (await signUpCast(app, ['Owner Admin', 'Ben Reader', 'Cy Reader'])) as [Person, Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  clock = () => new Date()
  await clearContent(handle.db)
  await handle.db.delete(media)
  await handle.db.delete(mediaUploads)
  await app.blobs.delete(app.blobs.keys())
})

const db = () => handle.db
const WEBP: UploadRequest = { kind: 'post', mime: 'image/webp', bytes: 1000, width: 40, height: 30 }

/** Asks for a ticket as `p` and returns the reply. */
const ticket = (p: Person, input: Partial<UploadRequest> = {}) => as(p)<UploadTicketWire>('POST', DATA_ROUTES.mediaUploads(), { ...WEBP, ...input })

/** What the browser does: the ticket's fields, then the file as the last part, POSTed to the bucket. */
async function send(t: UploadTicketWire, body: Uint8Array, fields: Record<string, string> = {}): Promise<Response> {
  const form = new FormData()
  for (const [name, value] of Object.entries({ ...t.upload.fields, ...fields })) form.append(name, value)
  form.append('file', new Blob([body as Uint8Array<ArrayBuffer>]))
  return app.blobs.post(t.upload.url, form)
}

/** A ticket for `input` and the file sent to the bucket. */
async function uploaded(p: Person, body: Uint8Array, input: Partial<UploadRequest> = {}): Promise<UploadTicketWire> {
  const t = await ticket(p, { bytes: body.length, ...input })
  expect(t.status, t.text).toBe(200)
  expect((await send(t.data, body)).status).toBe(204)
  return t.data
}

const complete = (p: Person, id: string) => as(p)<MediaWire>('POST', DATA_ROUTES.mediaComplete(id))
const rowOf = async (id: string) => (await db().select().from(media).where(eq(media.id, id)))[0]
const get = (p: Person, id: string, variant?: 'thumb') => app.dataFetch(DATA_ROUTES.media(id, variant), { cookie: p.cookie })
const attach = (id: string) => db().update(media).set({ attachedAt: new Date() }).where(eq(media.id, id))

describe('POST /media/uploads', () => {
  it('needs a session and a same-origin request', async () => {
    const anonymous = await client(app)<UploadTicketWire>('POST', DATA_ROUTES.mediaUploads(), WEBP)
    expect(anonymous.status).toBe(401)
    const noOrigin = await as(a)<UploadTicketWire>('POST', DATA_ROUTES.mediaUploads(), WEBP, { origin: null })
    expect(noOrigin.status).toBe(403)
    expect(noOrigin.error).toMatchObject({ code: 'bad_origin' })
    expect(await db().select().from(media)).toHaveLength(0)
  })

  it('answers a presigned POST with the tagging field, and keeps a pending row and a ticket row', async () => {
    const t = await ticket(a)
    expect(t.status).toBe(200)
    const { mediaId, upload } = t.data
    expect(upload.fields.key).toBe(uploadKey(mediaId)) // the staging key: the browser never writes media/<id>
    expect(upload.fields['Content-Type']).toBe('image/webp')
    expect(upload.fields['Cache-Control']).toBe('private, max-age=31536000, immutable')
    expect(upload.fields.tagging).toBe('<Tagging><TagSet><Tag><Key>state</Key><Value>unattached</Value></Tag></TagSet></Tagging>')
    expect(await rowOf(mediaId)).toMatchObject({ ownerId: a.id, kind: 'post', mime: 'image/webp', width: 40, height: 30, bytes: 1000, status: 'pending', thumb: 'unknown', attachedAt: null, isSeed: false })
    expect(await db().select().from(mediaUploads).where(eq(mediaUploads.id, mediaId))).toHaveLength(1)
  })

  it('refuses a declared type or size outside the limits (media_invalid), leaving no row', async () => {
    const cases: Partial<UploadRequest>[] = [
      { bytes: MEDIA_LIMITS.webpMaxBytes + 1 },
      { mime: 'image/gif', bytes: MEDIA_LIMITS.gifMaxBytes + 1 },
      { width: 1601 },
      { kind: 'avatar', width: 255, height: 256 },
      { kind: 'avatar', mime: 'image/gif', width: 256, height: 256 },
    ]
    for (const input of cases) {
      const r = await ticket(a, input)
      expect(r.status, JSON.stringify(input)).toBe(400)
      expect(r.error).toMatchObject({ code: 'invalid_input', reason: 'media_invalid' })
    }
    expect((await ticket(a, { mime: 'image/png' as 'image/webp' })).status).toBe(400)
    expect(await db().select().from(media)).toHaveLength(0)
    expect(await db().select().from(mediaUploads)).toHaveLength(0)
  })

  it('refuses a GIF over 1600 px on a side at the ticket', async () => {
    const r = await ticket(a, { mime: 'image/gif', width: 65535, height: 65535 })
    expect(r.status).toBe(400)
    expect(r.error).toMatchObject({ reason: 'media_invalid' })
    expect((await ticket(a, { mime: 'image/gif', width: 1601, height: 10 })).status).toBe(400)
    expect((await ticket(a, { mime: 'image/gif', width: 1600, height: 1600 })).status).toBe(200)
  })

  it('refuses a body that is not valid JSON of the right shape', async () => {
    const r = await as(a)('POST', DATA_ROUTES.mediaUploads(), { kind: 'post' })
    expect(r.status).toBe(400)
    expect(r.error?.code).toBe('invalid_input')
  })

  it('answers uploads_paused (409 conflict) when no storage is configured', async () => {
    const routes = createDataRoutes({ db: () => db(), auth: () => app.auth, env: () => testEnv(), now: () => new Date() })
    const router = createRouter(routes, { allowedOrigins: () => ['http://localhost:5173'] })
    const res = await router(
      new Request('http://localhost:5173' + DATA_ROUTES.mediaUploads(), {
        method: 'POST',
        headers: { cookie: a.cookie, origin: 'http://localhost:5173', 'content-type': 'application/json' },
        body: JSON.stringify(WEBP),
      }),
    )
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: { code: string; reason: string } }).error).toMatchObject({ code: 'conflict', reason: 'uploads_paused' })
    expect(await db().select().from(media)).toHaveLength(0)
  })

  it('the storage server (policy) refuses a body over the limit, another Content-Type and a missing tagging field, storing nothing', async () => {
    const t = await ticket(a, { bytes: 1000 })
    const over = await send(t.data, new Uint8Array(MEDIA_LIMITS.webpMaxBytes + 1))
    expect(over.status).toBe(400)
    const svg = await send(t.data, fx.svg(), { 'Content-Type': 'image/svg+xml' })
    expect(svg.status).toBe(403)
    const noTags = await app.blobs.post(t.data.upload.url, (() => {
      const form = new FormData()
      for (const [k, v] of Object.entries(t.data.upload.fields)) if (k !== 'tagging') form.append(k, v)
      form.append('file', new Blob([new Uint8Array(10)]))
      return form
    })())
    expect(noTags.status).toBe(403)
    expect(app.blobs.keys()).toEqual([])
  })
})

describe('POST /media/:id/complete', () => {
  it('makes a real WebP ready with its real size, and is idempotent', async () => {
    const body = fx.webpVp8x(40, 30)
    const t = await uploaded(a, body, { bytes: body.length + 50 })
    const done = await complete(a, t.mediaId)
    expect(done.status, done.text).toBe(200)
    expect(done.data).toEqual({ id: t.mediaId, kind: 'post', mime: 'image/webp', width: 40, height: 30, bytes: body.length })
    expect(await rowOf(t.mediaId)).toMatchObject({ status: 'ready', bytes: body.length })
    expect((await complete(a, t.mediaId)).data).toEqual(done.data)
  })

  it('accepts a GIF, and a 256 x 256 WebP avatar', async () => {
    const gif = fx.gifAnimated(40, 30)
    const g = await uploaded(a, gif, { mime: 'image/gif', width: 40, height: 30 })
    expect((await complete(a, g.mediaId)).data).toMatchObject({ mime: 'image/gif', bytes: gif.length })
    const avatar = fx.webpVp8(256, 256)
    const v = await uploaded(a, avatar, { kind: 'avatar', width: 256, height: 256 })
    expect((await complete(a, v.mediaId)).data).toMatchObject({ kind: 'avatar', width: 256, height: 256 })
  })

  const hostile: [string, () => Uint8Array, Partial<UploadRequest>][] = [
    ['a PNG renamed .webp', () => fx.png(40, 30), {}],
    ['an SVG', () => fx.svg(), {}],
    ['HTML', () => fx.html(), {}],
    ['HTML with a RIFF prefix', () => fx.riffHtml(), {}],
    ['a GIF header on JPEG bytes', () => fx.gifOnJpeg(), { mime: 'image/gif', width: 40, height: 30 }],
    ['a JPEG declared as WebP', () => fx.jpeg(40, 30), {}],
    ['a WebP declared as GIF', () => fx.webpVp8x(40, 30), { mime: 'image/gif' }],
    ['an avatar 255 x 256 in the header', () => fx.webpVp8(255, 256), { kind: 'avatar', width: 256, height: 256 }],
    ['declared 1600 x 1200, header 1601 x 1200', () => fx.webpVp8x(1601, 1200), { width: 1600, height: 1200 }],
    ['declared 1600 x 1200, header 4000 x 3000', () => fx.webpVp8x(4000, 3000), { width: 1600, height: 1200 }],
    ['a GIF 65535 x 65535 in the header, declared 40 x 30 (header vs declared)', () => fx.gifAnimated(65535, 65535), { mime: 'image/gif' }],
    ['a WebP larger than declared', () => new Uint8Array([...fx.webpVp8x(40, 30), ...new Uint8Array(500)]), { bytes: 100 }],
  ]
  it.each(hostile)('refuses %s, leaving no object and no row', async (_name, bytes, input) => {
    const body = bytes()
    const t = await ticket(a, { bytes: body.length, ...input })
    expect(t.status, t.text).toBe(200)
    // Declared smaller than the object: the policy would refuse a larger body, so send within the policy's range.
    expect((await send(t.data, body)).status).toBe(204)
    const done = await complete(a, t.data.mediaId)
    expect(done.status).toBe(400)
    expect(done.error).toMatchObject({ code: 'invalid_input', reason: 'media_invalid' })
    expect(app.blobs.keys()).toEqual([])
    expect(await rowOf(t.data.mediaId)).toBeUndefined()
  })

  it('a refused file also loses a thumbnail the Lambda already wrote, and a throwing delete still answers 400 with the row gone', async () => {
    const t = await uploaded(a, fx.png(40, 30))
    await app.blobs.put(thumbKey(t.mediaId), new Uint8Array([1]), 'image/webp', 'unattached')
    expect((await complete(a, t.mediaId)).status).toBe(400)
    expect(app.blobs.keys()).toEqual([])
    expect(await rowOf(t.mediaId)).toBeUndefined()

    const u = await uploaded(a, fx.svg())
    const original = app.blobs.delete.bind(app.blobs)
    app.blobs.delete = async () => {
      throw new Error('S3 is down')
    }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const done = await complete(a, u.mediaId)
      expect(done.status).toBe(400)
      expect(done.error).toMatchObject({ reason: 'media_invalid' })
      expect(log).toHaveBeenCalledWith('[api] media delete failed Error')
    } finally {
      app.blobs.delete = original
      log.mockRestore()
    }
    expect(await rowOf(u.mediaId)).toBeUndefined()
  })

  it('refuses a GIF over 1600 px by the cap alone (declared and header agree, size and format are fine)', async () => {
    const id = 'cap-only'
    const body = fx.gifAnimated(65535, 65535)
    await db().insert(media).values({ id, ownerId: a.id, kind: 'post', mime: 'image/gif', width: 65535, height: 65535, bytes: body.length, status: 'pending' })
    await app.blobs.put(uploadKey(id), body, 'image/gif', 'unattached')
    const done = await complete(a, id)
    expect(done.status).toBe(400)
    expect(done.error).toMatchObject({ reason: 'media_invalid' })
    expect(app.blobs.keys()).toEqual([])
    expect(await rowOf(id)).toBeUndefined()
  })

  it('two concurrent completes with a re-POST between them copy once, and media/<id> keeps the first bytes', async () => {
    const x = fx.webpVp8x(40, 30)
    const t = await uploaded(a, x)
    const copy = app.blobs.copyIfMatch.bind(app.blobs)
    let copies = 0
    let reached!: () => void
    let release!: () => void
    const inCopy = new Promise<void>((resolve) => (reached = resolve))
    const gate = new Promise<void>((resolve) => (release = resolve))
    // The first call is held right after its copy, before it deletes the staging object and marks the row ready.
    app.blobs.copyIfMatch = async (from: string, to: string, etag: string) => {
      copies += 1
      const copied = await copy(from, to, etag)
      reached()
      await gate
      return copied
    }
    try {
      const first = complete(a, t.mediaId)
      await Promise.race([
        inCopy,
        first.then(() => {
          throw new Error('the first call did not reach the copy')
        }),
      ])
      const second = complete(a, t.mediaId) // waits for the row lock
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect((await send(t, new Uint8Array([...fx.webpVp8x(40, 30), 9, 9, 9]))).status).toBe(204) // the form is used again
      release()
      const [one, two] = await Promise.all([first, second])
      expect([one.status, two.status]).toEqual([200, 200])
      expect(two.data).toEqual(one.data)
    } finally {
      release()
      app.blobs.copyIfMatch = copy
    }
    expect(copies).toBe(1)
    expect(app.blobs.keys()).toEqual([mediaKey(t.mediaId)])
    expect((await app.blobs.read(mediaKey(t.mediaId)))!.body).toEqual(x)
    expect(await rowOf(t.mediaId)).toMatchObject({ status: 'ready', bytes: x.length })
  })

  it('a copy that fails refuses the call, deleting the row and every object', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    await app.blobs.put(thumbKey(t.mediaId), new Uint8Array([1]), 'image/webp', 'unattached')
    const copy = app.blobs.copyIfMatch.bind(app.blobs)
    app.blobs.copyIfMatch = async () => false
    try {
      const done = await complete(a, t.mediaId)
      expect(done.status).toBe(400)
      expect(done.error).toMatchObject({ reason: 'media_invalid' })
    } finally {
      app.blobs.copyIfMatch = copy
    }
    expect(app.blobs.keys()).toEqual([])
    expect(await rowOf(t.mediaId)).toBeUndefined()
  })

  it('a complete that cannot get the row lock within 3 s answers a retryable conflict and changes nothing', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    let outcome: Reply<MediaWire> | undefined
    let took = 0
    await db().transaction(async (tx) => {
      await tx.select().from(media).where(eq(media.id, t.mediaId)).for('update') // another call holds the row
      const started = Date.now()
      outcome = await complete(a, t.mediaId)
      took = Date.now() - started
    })
    expect(outcome!.status).toBe(409)
    expect(outcome!.error).toMatchObject({ code: 'conflict' })
    expect(outcome!.error!.message).toMatch(/try again/i)
    expect(took).toBeGreaterThanOrEqual(2900)
    expect(took).toBeLessThan(8000)
    // Nothing changed: the retry, with the lock free, completes.
    expect(app.blobs.keys()).toEqual([uploadKey(t.mediaId)])
    expect((await complete(a, t.mediaId)).status).toBe(200)
  }, 20_000)

  it('a ready row is not checked again: a second complete changes no object', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    expect((await complete(a, t.mediaId)).status).toBe(200)
    const copy = app.blobs.copyIfMatch.bind(app.blobs)
    let copies = 0
    app.blobs.copyIfMatch = async (...args) => {
      copies += 1
      return copy(...args)
    }
    try {
      expect((await complete(a, t.mediaId)).status).toBe(200)
    } finally {
      app.blobs.copyIfMatch = copy
    }
    expect(copies).toBe(0)
  })

  it('copies the checked object to media/<id> and removes the staging object; the copy is unattached with the cache header', async () => {
    const body = fx.webpVp8x(40, 30)
    const t = await uploaded(a, body)
    expect(app.blobs.keys()).toEqual([uploadKey(t.mediaId)])
    expect((await complete(a, t.mediaId)).status).toBe(200)
    expect(app.blobs.keys()).toEqual([mediaKey(t.mediaId)])
    expect(app.blobs.stateOf(mediaKey(t.mediaId))).toBe('unattached')
    expect(app.blobs.cacheControlOf(mediaKey(t.mediaId))).toBe('private, max-age=31536000, immutable')
    expect((await app.blobs.read(mediaKey(t.mediaId)))!).toEqual({ body, contentType: 'image/webp' })
  })

  it('a POST to the same presigned form after complete changes nothing under media/<id>', async () => {
    const body = fx.webpVp8x(40, 30)
    const t = await uploaded(a, body)
    expect((await complete(a, t.mediaId)).status).toBe(200)
    // The browser (or someone who kept the form) sends other bytes, a hostile file of an allowed size, to the same ticket.
    expect((await send(t, fx.svg())).status).toBe(204)
    expect((await app.blobs.read(mediaKey(t.mediaId)))!.body).toEqual(body)
    expect(await rowOf(t.mediaId)).toMatchObject({ status: 'ready', bytes: body.length })
    // A second complete is a no-op: it neither checks nor copies the new staging object.
    expect((await complete(a, t.mediaId)).status).toBe(200)
    expect((await app.blobs.read(mediaKey(t.mediaId)))!.body).toEqual(body)
    // Reads go to media/<id>, never to the staging key.
    await attach(t.mediaId)
    expect(new URL((await get(b, t.mediaId)).headers.get('location')!).pathname.slice(1)).toBe(mediaKey(t.mediaId))
  })

  it('a POST between the check and the copy makes complete refuse, leaving no object and no row', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    const head = app.blobs.head.bind(app.blobs)
    app.blobs.head = async (k: string) => {
      const found = await head(k)
      // The ticket is used again right after the check read the ETag.
      if (k === uploadKey(t.mediaId)) {
        app.blobs.head = head
        expect((await send(t, new Uint8Array([...fx.webpVp8x(40, 30), 1, 2, 3]))).status).toBe(204)
      }
      return found
    }
    try {
      const done = await complete(a, t.mediaId)
      expect(done.status).toBe(400)
      expect(done.error).toMatchObject({ code: 'invalid_input', reason: 'media_invalid' })
    } finally {
      app.blobs.head = head
    }
    expect(app.blobs.keys()).toEqual([])
    expect(await rowOf(t.mediaId)).toBeUndefined()
  })

  it('a row update that fails after a good copy leaves media/<id> in place, and a retry of complete succeeds', async () => {
    const body = fx.webpVp8x(40, 30)
    const t = await uploaded(a, body)
    // A constraint that refuses `ready` stands in for a database failure at the update (NOT VALID: old rows are not checked).
    await db().execute(sql`alter table media add constraint tmp_no_ready check (status <> 'ready') not valid`)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const failed = await complete(a, t.mediaId)
      expect(failed.status).toBe(500)
    } finally {
      log.mockRestore()
      await db().execute(sql`alter table media drop constraint tmp_no_ready`)
    }
    expect(await rowOf(t.mediaId)).toMatchObject({ status: 'pending' })
    expect(app.blobs.keys()).toEqual([mediaKey(t.mediaId)]) // copied, staging deleted before the update
    const retry = await complete(a, t.mediaId)
    expect(retry.status, retry.text).toBe(200)
    expect(await rowOf(t.mediaId)).toMatchObject({ status: 'ready', bytes: body.length })
    expect((await app.blobs.read(mediaKey(t.mediaId)))!.body).toEqual(body)
  })

  it('recovery checks the object it finds at media/<id> like any upload: a good one passes, a bad one is refused with its row', async () => {
    const body = fx.webpVp8x(40, 30)
    const good = await ticket(a, { bytes: body.length })
    await app.blobs.put(mediaKey(good.data.mediaId), body, 'image/webp', 'unattached')
    const done = await complete(a, good.data.mediaId)
    expect(done.status, done.text).toBe(200)
    expect(await rowOf(good.data.mediaId)).toMatchObject({ status: 'ready', bytes: body.length })

    const cases: [string, Uint8Array, string][] = [
      ['a PNG', fx.png(40, 30), 'image/webp'],
      ['a WebP of other dimensions', fx.webpVp8x(41, 30), 'image/webp'],
      ['another content type', body, 'image/png'],
      ['more bytes than declared', new Uint8Array([...body, ...new Uint8Array(500)]), 'image/webp'],
    ]
    for (const [label, bytes, type] of cases) {
      const bad = await ticket(a, { bytes: body.length })
      await app.blobs.put(mediaKey(bad.data.mediaId), bytes, type, 'unattached')
      await app.blobs.put(thumbKey(bad.data.mediaId), new Uint8Array([1]), 'image/webp', 'unattached')
      const refused = await complete(a, bad.data.mediaId)
      expect(refused.status, label).toBe(400)
      expect(refused.error, label).toMatchObject({ reason: 'media_invalid' })
      expect(await rowOf(bad.data.mediaId), label).toBeUndefined()
      expect(app.blobs.keys().filter((k) => k.includes(bad.data.mediaId)), label).toEqual([])
    }
    expect(app.blobs.keys()).toEqual([mediaKey(good.data.mediaId)])
  })

  it('answers media_invalid while the object has not arrived, and keeps the row for a retry', async () => {
    const t = await ticket(a)
    const early = await complete(a, t.data.mediaId)
    expect(early.error).toMatchObject({ code: 'invalid_input', reason: 'media_invalid' })
    // The two cases differ in text for people reading logs and tests only. The UI never parses it (SPEC §9): it maps the
    // reason `media_invalid` to its own i18n copy, and the browser knows which case it is in (an upload that finished or not).
    const refused = await complete(a, (await uploaded(a, fx.svg())).mediaId)
    expect(early.error!.message).not.toBe(refused.error!.message)
    expect(await rowOf(t.data.mediaId)).toMatchObject({ status: 'pending' })
    expect((await send(t.data, fx.webpVp8x(40, 30))).status).toBe(204)
    expect((await complete(a, t.data.mediaId)).status).toBe(200)
  })

  it('is for the owner only', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    expect((await complete(b, t.mediaId)).status).toBe(404)
    expect((await complete(a, 'nope')).status).toBe(404)
    expect(await rowOf(t.mediaId)).toMatchObject({ status: 'pending' })
  })
})

describe('quota, rate and the shared caps', () => {
  it('refuses a request that would pass 40 MB with ready and pending rows (quota_exceeded, 409)', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    await db().update(media).set({ status: 'ready', bytes: Math.round(39.5 * MB) }).where(eq(media.id, t.mediaId))
    const over = await ticket(a, { bytes: 1 * MB })
    expect(over.status).toBe(409)
    expect(over.error).toMatchObject({ code: 'conflict', reason: 'quota_exceeded' })
    expect((await ticket(a, { bytes: 0.5 * MB })).status).toBe(200) // exactly 40 MB is allowed

    // Pending rows count the same way; another person is not affected.
    expect((await ticket(a, { bytes: 1 })).error).toMatchObject({ reason: 'quota_exceeded' })
    expect((await ticket(b, { bytes: 1 * MB })).status).toBe(200)
  })

  it('gives a chat image (kind message) a ticket under the same limits, quota and rate (RC.8)', async () => {
    const ok = await ticket(a, { kind: 'message' })
    expect(ok.status, ok.text).toBe(200)
    expect(await rowOf(ok.data.mediaId)).toMatchObject({ kind: 'message', status: 'pending', ownerId: a.id })
    expect(await db().select().from(mediaUploads).where(eq(mediaUploads.id, ok.data.mediaId))).toHaveLength(1)
    // The same size limits as a post image, and a chat GIF side cap.
    expect((await ticket(a, { kind: 'message', bytes: MEDIA_LIMITS.webpMaxBytes + 1 })).error).toMatchObject({ reason: 'media_invalid' })
    expect((await ticket(a, { kind: 'message', mime: 'image/gif', bytes: MEDIA_LIMITS.gifMaxBytes })).status).toBe(200)
    expect((await ticket(a, { kind: 'message', mime: 'image/gif', bytes: MEDIA_LIMITS.gifMaxBytes + 1 })).status).toBe(400)
    expect((await ticket(a, { kind: 'message', width: 1601 })).status).toBe(400)
    // The quota is the person's one 40 MB, whatever the kinds: chat pictures and posts share it.
    await db().update(media).set({ status: 'ready', bytes: Math.round(39.5 * MB), kind: 'post' }).where(eq(media.id, ok.data.mediaId))
    expect((await ticket(a, { kind: 'message', bytes: 1 * MB })).error).toMatchObject({ code: 'conflict', reason: 'quota_exceeded' })
    expect((await ticket(b, { kind: 'message', bytes: 1 * MB })).status).toBe(200)
  })

  it('counts the person\'s pending rows, and not seed rows', async () => {
    await db().insert(media).values({ id: 'seed-1', ownerId: a.id, kind: 'post', mime: 'image/webp', width: 1, height: 1, bytes: 2000 * MB, status: 'ready', isSeed: true })
    expect((await ticket(a, { bytes: 1 * MB })).status).toBe(200)
    expect((await ticket(a, { bytes: 1.5 * MB })).status).toBe(200)
  })

  it('pauses uploads when the shared storage is full (4096 MB), seed rows excluded', async () => {
    const big = Math.round(2047 * MB)
    await db().insert(media).values([
      { id: 'big-1', ownerId: b.id, kind: 'post', mime: 'image/webp', width: 1, height: 1, bytes: big, status: 'ready' },
      { id: 'big-2', ownerId: c.id, kind: 'post', mime: 'image/webp', width: 1, height: 1, bytes: big, status: 'ready' },
      { id: 'big-3', ownerId: c.id, kind: 'post', mime: 'image/webp', width: 1, height: 1, bytes: 1 * MB, status: 'ready' },
      { id: 'seed-big', ownerId: c.id, kind: 'post', mime: 'image/webp', width: 1, height: 1, bytes: big, status: 'ready', isSeed: true },
    ])
    // 4095 MB stored: 1 MB still fits, 1.5 MB does not.
    const full = await ticket(a, { bytes: 1.5 * MB })
    expect(full.status).toBe(409)
    expect(full.error).toMatchObject({ code: 'conflict', reason: 'uploads_paused' })
    expect((await ticket(a, { bytes: 1 * MB })).status).toBe(200)
  })

  /** `n` ticket rows of this UTC month by nobody in particular (the cohort's earlier uploads). */
  const monthOf = async (n: number) => {
    const start = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1))
    await db().insert(mediaUploads).values(Array.from({ length: n }, (_, i) => ({ id: `old-${i}`, userId: 'someone-else', createdAt: start })))
  }

  it('at 399 uploads this month two concurrent requests get one ticket and one uploads_paused', async () => {
    await monthOf(MEDIA_LIMITS.monthlyUploads - 1)
    // Hold the quota lock so that both requests are in flight and waiting at the same moment, whatever the timing.
    let settled = 0
    let pending: Promise<[Reply<UploadTicketWire>, Reply<UploadTicketWire>]> | undefined
    await db().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('media-quota'))`)
      pending = Promise.all([ticket(b), ticket(c)]).then((both) => {
        settled = 2
        return both
      })
      await new Promise((resolve) => setTimeout(resolve, 400))
      expect(settled, 'the requests wait for the lock').toBe(0)
    })
    const [first, second] = await pending!
    expect([first.status, second.status].sort()).toEqual([200, 409])
    const refused = first.status === 409 ? first : second
    expect(refused.error).toMatchObject({ code: 'conflict', reason: 'uploads_paused' })
    expect(await db().select().from(media)).toHaveLength(1)
    // And the same person twice at once.
    await db().delete(mediaUploads).where(eq(mediaUploads.userId, b.id))
    await db().delete(mediaUploads).where(eq(mediaUploads.userId, c.id))
    await db().delete(media)
    const [x, y] = await Promise.all([ticket(a), ticket(a)])
    expect([x.status, y.status].sort()).toEqual([200, 409])
  })

  it('does not lower the month count when an upload is discarded', async () => {
    await monthOf(MEDIA_LIMITS.monthlyUploads - 2)
    const t1 = await ticket(a)
    expect(t1.status).toBe(200)
    expect((await as(a)('DELETE', DATA_ROUTES.media(t1.data.mediaId))).status).toBe(200)
    expect((await ticket(a)).status).toBe(200) // the 400th
    const paused = await ticket(a)
    expect(paused.status).toBe(409)
    expect(paused.error).toMatchObject({ reason: 'uploads_paused' })
  })

  it('last month\'s uploads do not count, and rows older than 40 days are pruned', async () => {
    const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1) - 1000)
    const old = new Date(Date.now() - 41 * 24 * 3600_000)
    await db().insert(mediaUploads).values([
      ...Array.from({ length: 450 }, (_, i) => ({ id: `last-${i}`, userId: 'x', createdAt: lastMonth })),
      { id: 'ancient', userId: 'x', createdAt: old },
    ])
    expect((await ticket(a)).status).toBe(200)
    expect(await db().select().from(mediaUploads).where(eq(mediaUploads.id, 'ancient'))).toHaveLength(0)
  })

  it('refuses the 31st ticket in 10 minutes (rate_limited, 429)', async () => {
    for (let i = 0; i < RATE_UPLOADS.max; i++) expect((await ticket(a)).status, `ticket ${i + 1}`).toBe(200)
    const r = await ticket(a)
    expect(r.status).toBe(429)
    expect(r.error?.code).toBe('rate_limited')
    expect((await ticket(b)).status).toBe(200)
    // Ten minutes later the window has moved on.
    clock = () => new Date(Date.now() + (RATE_UPLOADS.windowMin * 60 + 5) * 1000)
    expect((await ticket(a)).status).toBe(200)
  })

  it('sweeps stale unattached rows even when the request is then refused by the rate limit', async () => {
    const first = await ticket(a)
    for (let i = 1; i < RATE_UPLOADS.max; i++) expect((await ticket(a)).status).toBe(200)
    await db().update(media).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(media.id, first.data.mediaId))
    expect((await ticket(a)).status).toBe(429)
    expect(await rowOf(first.data.mediaId)).toBeUndefined()
  })

  it('deletes the person\'s unattached rows older than a day on the next request, and keeps attached ones', async () => {
    const stale = await ticket(a)
    const attached = await ticket(a)
    await attach(attached.data.mediaId)
    await db().update(media).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(inArray(media.id, [stale.data.mediaId, attached.data.mediaId]))
    const other = await ticket(b)
    await db().update(media).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(media.id, other.data.mediaId))
    expect((await ticket(a)).status).toBe(200)
    expect(await rowOf(stale.data.mediaId)).toBeUndefined()
    expect(await rowOf(attached.data.mediaId)).toBeDefined()
    expect(await rowOf(other.data.mediaId)).toBeDefined() // someone else's rows are swept on their own request
  })
})

describe('GET /media/usage', () => {
  it('sums the caller\'s own ready and pending bytes against the 40 MB quota, seed rows and other people excluded', async () => {
    expect((await as(a)<{ usedBytes: number; quota: number }>('GET', DATA_ROUTES.mediaUsage())).data).toEqual({ usedBytes: 0, quota: MEDIA_LIMITS.personQuota })
    await uploaded(a, fx.webpVp8x(40, 30), { bytes: fx.webpVp8x(40, 30).length })
    await ticket(a, { bytes: 5000 }) // pending, still counts
    await ticket(b, { bytes: 7000 })
    await db().insert(media).values({ id: 'seed-u', ownerId: a.id, kind: 'post', mime: 'image/webp', width: 1, height: 1, bytes: 9999, status: 'ready', isSeed: true })
    const mine = await as(a)<{ usedBytes: number; quota: number }>('GET', DATA_ROUTES.mediaUsage())
    expect(mine.status).toBe(200)
    expect(mine.data).toEqual({ usedBytes: fx.webpVp8x(40, 30).length + 5000, quota: MEDIA_LIMITS.personQuota })
    expect((await as(b)<{ usedBytes: number }>('GET', DATA_ROUTES.mediaUsage())).data.usedBytes).toBe(7000)
  })

  it('does not count an unattached row older than the 24 h sweep, nor one that is attached', async () => {
    const now = new Date()
    const at = (hours: number) => new Date(now.getTime() - hours * 3_600_000)
    const row = { ownerId: a.id, kind: 'post', mime: 'image/webp', width: 1, height: 1, status: 'ready', isSeed: false } as const
    await db().insert(media).values([
      { ...row, id: 'old-unattached', bytes: 1000, createdAt: at(25) },
      { ...row, id: 'fresh-unattached', bytes: 200, createdAt: at(23) },
      { ...row, id: 'old-attached', bytes: 30, createdAt: at(25), attachedAt: at(24) },
    ])
    clock = () => now
    expect((await as(a)<{ usedBytes: number }>('GET', DATA_ROUTES.mediaUsage())).data.usedBytes).toBe(230)
  })

  it('needs a session, and is not mistaken for a media id', async () => {
    expect((await client(app)('GET', DATA_ROUTES.mediaUsage())).status).toBe(401)
  })
})

describe('GET /media/cohort (admin only)', () => {
  it('gives the admin the cohort total of stored bytes (seed rows out) and this UTC month\'s uploads against the caps', async () => {
    const now = new Date('2026-07-15T12:00:00Z')
    clock = () => now
    const row = { kind: 'post', mime: 'image/webp', width: 1, height: 1, status: 'ready', isSeed: false } as const
    await db().insert(media).values([
      { ...row, id: 'c-a', ownerId: a.id, bytes: 1000, attachedAt: now },
      { ...row, id: 'c-b', ownerId: b.id, bytes: 500, attachedAt: now },
      { ...row, id: 'c-seed', ownerId: b.id, bytes: 9999, isSeed: true },
    ])
    await db().insert(mediaUploads).values([
      { id: 'c-a', userId: a.id, createdAt: new Date('2026-07-02T00:00:00Z') },
      { id: 'c-b', userId: b.id, createdAt: new Date('2026-07-10T00:00:00Z') },
      { id: 'c-old', userId: b.id, createdAt: new Date('2026-06-30T23:59:59Z') },
    ])
    const reply = await as(a)<unknown>('GET', DATA_ROUTES.mediaCohort())
    expect(reply.status).toBe(200)
    expect(reply.data).toEqual({ usedBytes: 1500, cap: MEDIA_LIMITS.totalCap, uploadsThisMonth: 2, uploadsCap: MEDIA_LIMITS.monthlyUploads })
  })

  it('refuses a member (403) and a visitor (401), and is not mistaken for a media id', async () => {
    expect((await as(b)('GET', DATA_ROUTES.mediaCohort())).status).toBe(403)
    expect((await client(app)('GET', DATA_ROUTES.mediaCohort())).status).toBe(401)
  })
})

describe('GET /media/:id', () => {
  it('shows a ready but unattached image only to its owner, and an attached one to every member', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    expect((await complete(a, t.mediaId)).status).toBe(200)
    expect((await get(b, t.mediaId)).status).toBe(404)
    expect((await get(a, t.mediaId)).status).toBe(302)
    await attach(t.mediaId)
    const seen = await get(b, t.mediaId)
    expect(seen.status).toBe(302)
    expect(seen.headers.get('location')).toContain(`/${mediaKey(t.mediaId)}?`)
    expect(seen.headers.get('cache-control')).toBe('private, max-age=3600')
  })

  it("answers not_found for a chat image (kind 'message') attached to no message, owner and the original and the thumbnail included", async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    expect((await complete(a, t.mediaId)).status).toBe(200)
    await attach(t.mediaId)
    await db().update(media).set({ kind: 'message' }).where(eq(media.id, t.mediaId))
    for (const who of [a, b]) {
      expect((await get(who, t.mediaId)).status).toBe(404)
      expect((await get(who, t.mediaId, 'thumb')).status).toBe(404)
    }
    await db().update(media).set({ kind: 'post' }).where(eq(media.id, t.mediaId))
    expect((await get(b, t.mediaId)).status).toBe(302)
  })

  it('reads a chat image not sent yet only as its owner (the membership rule is in chat-media.db.test.ts)', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30), { kind: 'message' })
    expect((await complete(a, t.mediaId)).status).toBe(200)
    expect(await rowOf(t.mediaId)).toMatchObject({ kind: 'message', status: 'ready', attachedAt: null })
    expect((await get(a, t.mediaId)).status).toBe(302)
    expect((await get(a, t.mediaId, 'thumb')).status).toBe(302)
    expect((await get(b, t.mediaId)).status).toBe(404)
  })

  it('answers not_found for a pending row, owner included: media/<id> does not exist before complete', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    expect((await get(a, t.mediaId)).status).toBe(404)
    expect((await get(a, t.mediaId, 'thumb')).status).toBe(404)
    expect((await complete(a, t.mediaId)).status).toBe(200)
    expect((await get(a, t.mediaId)).status).toBe(302)
  })

  it('hides a pending row from others even when it says attached, and answers 404 for an unknown id and 401 without a session', async () => {
    const t = await ticket(a)
    await attach(t.data.mediaId)
    expect((await get(b, t.data.mediaId)).status).toBe(404)
    expect((await get(a, 'missing')).status).toBe(404)
    expect((await app.dataFetch(DATA_ROUTES.media(t.data.mediaId))).status).toBe(401)
  })

  it('gives the same Location for two reads in the same week and another one the next week', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    await complete(a, t.mediaId)
    await attach(t.mediaId)
    const at = (iso: string) => {
      clock = () => new Date(iso)
    }
    at('2026-12-09T10:00:00Z') // Wednesday
    const wed = (await get(b, t.mediaId)).headers.get('location')
    at('2026-12-11T20:00:00Z') // Friday
    const fri = (await get(b, t.mediaId)).headers.get('location')
    at('2026-12-15T10:00:00Z') // next Tuesday
    const next = (await get(b, t.mediaId)).headers.get('location')
    expect(wed).toBeTruthy()
    expect(fri).toBe(wed)
    expect(next).not.toBe(wed)
  })

  it('?v=thumb sends to the original while the thumbnail is unknown or none, and to thumbs/<id>.webp once it is ready', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    await complete(a, t.mediaId)
    await attach(t.mediaId)
    const key = async (variant?: 'thumb') => new URL((await get(b, t.mediaId, variant)).headers.get('location')!).pathname.slice(1)

    // Too young to look for (< 10 s): original.
    expect(await key('thumb')).toBe(mediaKey(t.mediaId))
    await db().update(media).set({ thumb: 'none' }).where(eq(media.id, t.mediaId))
    expect(await key('thumb')).toBe(mediaKey(t.mediaId))
    expect(await key()).toBe(mediaKey(t.mediaId))

    await db().update(media).set({ thumb: 'ready' }).where(eq(media.id, t.mediaId))
    expect(await key('thumb')).toBe(thumbKey(t.mediaId))
    expect(await key()).toBe(mediaKey(t.mediaId))
  })

  it('?v=thumb looks for the thumbnail from 10 s on, at most once a minute, and gives up after 5 minutes', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    await complete(a, t.mediaId)
    await attach(t.mediaId)
    const created = (await rowOf(t.mediaId))!.thumbCheckedAt!.getTime() // set by `complete`: the time the object was confirmed
    const key = async () => new URL((await get(b, t.mediaId, 'thumb')).headers.get('location')!).pathname.slice(1)
    let looks = 0
    const head = app.blobs.head.bind(app.blobs)
    app.blobs.head = async (k: string) => {
      if (k.startsWith('thumbs/')) looks += 1
      return head(k)
    }
    try {
      clock = () => new Date(created + 30_000)
      expect(await key()).toBe(mediaKey(t.mediaId)) // looked, missing, still unknown
      expect(looks).toBe(1)
      expect(await key()).toBe(mediaKey(t.mediaId)) // throttled
      expect(looks).toBe(1)
      expect((await rowOf(t.mediaId))!.thumb).toBe('unknown')

      await app.blobs.put(thumbKey(t.mediaId), new Uint8Array([1]), 'image/webp', 'attached')
      clock = () => new Date(created + 100_000)
      expect(await key()).toBe(thumbKey(t.mediaId)) // looked again after a minute: found
      expect(looks).toBe(2)
      expect(await rowOf(t.mediaId)).toMatchObject({ thumb: 'ready' })

      // A second image whose thumbnail never comes.
      const u = await uploaded(a, fx.webpVp8x(41, 30), { width: 41 })
      await complete(a, u.mediaId)
      await attach(u.mediaId)
      const born = (await rowOf(u.mediaId))!.thumbCheckedAt!.getTime()
      clock = () => new Date(born + 6 * 60_000)
      const res = await get(b, u.mediaId, 'thumb')
      expect(new URL(res.headers.get('location')!).pathname.slice(1)).toBe(mediaKey(u.mediaId))
      expect(await rowOf(u.mediaId)).toMatchObject({ thumb: 'none' })
    } finally {
      app.blobs.head = head
    }
  })
})

describe('thumbnail timing and errors', () => {
  it('counts the 10 s and the 5 min from the moment `complete` confirmed the object, not from the ticket', async () => {
    const t0 = Date.now()
    clock = () => new Date(t0)
    const t = await ticket(a)
    expect((await send(t.data, fx.webpVp8x(40, 30))).status).toBe(204)
    clock = () => new Date(t0 + 20 * 60_000) // the browser took 20 minutes between ticket and complete
    expect((await complete(a, t.data.mediaId)).status).toBe(200)
    await attach(t.data.mediaId)
    expect((await rowOf(t.data.mediaId))!.thumbCheckedAt!.getTime()).toBe(t0 + 20 * 60_000)
    let looks = 0
    const head = app.blobs.head.bind(app.blobs)
    app.blobs.head = async (k: string) => {
      if (k.startsWith('thumbs/')) looks += 1
      return head(k)
    }
    try {
      clock = () => new Date(t0 + 20 * 60_000 + 5_000)
      await get(b, t.data.mediaId, 'thumb')
      expect(looks).toBe(0) // 5 s after the upload, though 20 min after the ticket
      clock = () => new Date(t0 + 20 * 60_000 + 30_000)
      await get(b, t.data.mediaId, 'thumb')
      expect(looks).toBe(1)
      expect((await rowOf(t.data.mediaId))!.thumb).toBe('unknown') // 30 s after the upload: too early to give up
    } finally {
      app.blobs.head = head
    }
  })

  it('looks that find nothing leave the clock alone: unknown at +30, +90, +150, +210 s, none at +5 min 30 s', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    await complete(a, t.mediaId)
    await attach(t.mediaId)
    const ready = (await rowOf(t.mediaId))!.thumbCheckedAt!.getTime()
    for (const s of [30, 90, 150, 210]) {
      clock = () => new Date(ready + s * 1000)
      const res = await get(b, t.mediaId, 'thumb')
      expect(new URL(res.headers.get('location')!).pathname.slice(1), `+${s} s`).toBe(mediaKey(t.mediaId))
      expect(await rowOf(t.mediaId), `+${s} s`).toMatchObject({ thumb: 'unknown' })
      expect((await rowOf(t.mediaId))!.thumbCheckedAt!.getTime(), `+${s} s`).toBe(ready)
    }
    clock = () => new Date(ready + 330 * 1000)
    await get(b, t.mediaId, 'thumb')
    expect(await rowOf(t.mediaId)).toMatchObject({ thumb: 'none' })
  })

  it('?v=thumb redirects to the original, logs and keeps the state unknown when the thumbnail look throws', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    await complete(a, t.mediaId)
    await attach(t.mediaId)
    const ready = (await rowOf(t.mediaId))!.thumbCheckedAt!.getTime()
    clock = () => new Date(ready + 30_000)
    const head = app.blobs.head.bind(app.blobs)
    let looks = 0
    app.blobs.head = async (k: string) => {
      if (k.startsWith('thumbs/')) {
        looks += 1
        throw Object.assign(new Error('403 secret detail'), { name: 'AccessDenied' })
      }
      return head(k)
    }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = await get(b, t.mediaId, 'thumb')
      expect(res.status).toBe(302)
      expect(new URL(res.headers.get('location')!).pathname.slice(1)).toBe(mediaKey(t.mediaId))
      expect(log).toHaveBeenCalledWith('[api] thumbnail check failed AccessDenied') // the name only
      expect(await rowOf(t.mediaId)).toMatchObject({ thumb: 'unknown' })
      // The look is throttled even though it failed: a second read in the same minute makes no new look.
      looks = 0
      clock = () => new Date(ready + 50_000)
      expect((await get(b, t.mediaId, 'thumb')).status).toBe(302)
      expect(looks).toBe(0)
      clock = () => new Date(ready + 100_000)
      await get(b, t.mediaId, 'thumb')
      expect(looks).toBe(1) // a minute on, it tries again
    } finally {
      app.blobs.head = head
      log.mockRestore()
    }
  })
})

describe('nextThumbState', () => {
  const created = new Date('2026-12-09T10:00:00Z')
  const at = (s: number) => new Date(created.getTime() + s * 1000)
  it('follows the table: 5 s no look, 30 s found, 30 s missing, 6 min missing', () => {
    expect(nextThumbState({ thumb: 'unknown', readyAt: created }, at(5))).toBe('unknown')
    expect(nextThumbState({ thumb: 'unknown', readyAt: created }, at(30), true)).toBe('ready')
    expect(nextThumbState({ thumb: 'unknown', readyAt: created }, at(30), false)).toBe('unknown')
    expect(nextThumbState({ thumb: 'unknown', readyAt: created }, at(299), false)).toBe('unknown')
    expect(nextThumbState({ thumb: 'unknown', readyAt: created }, at(300), false)).toBe('none')
    expect(nextThumbState({ thumb: 'unknown', readyAt: created }, at(360), false)).toBe('none')
    expect(nextThumbState({ thumb: 'unknown', readyAt: created }, at(360))).toBe('unknown')
  })
  it('keeps ready and none', () => {
    expect(nextThumbState({ thumb: 'ready', readyAt: created }, at(400), false)).toBe('ready')
    expect(nextThumbState({ thumb: 'none', readyAt: created }, at(400), true)).toBe('none')
    expect(THUMB_FIRST_CHECK_MS).toBe(10_000)
  })
})

describe('DELETE /media/:id', () => {
  it('lets the owner discard an unattached image: the row and both objects go', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    await app.blobs.put(thumbKey(t.mediaId), new Uint8Array([1]), 'image/webp', 'unattached')
    const gone = await as(a)<{ ok: boolean }>('DELETE', DATA_ROUTES.media(t.mediaId))
    expect(gone.status).toBe(200)
    expect(gone.data).toEqual({ ok: true })
    expect(await rowOf(t.mediaId)).toBeUndefined()
    expect(app.blobs.keys()).toEqual([])
    expect((await as(a)('DELETE', DATA_ROUTES.media(t.mediaId))).status).toBe(404)
  })

  it('answers not_found when the row vanished and conflict when it got attached between the read and the delete', async () => {
    // The DELETE waits on a row lock held by this test's transaction; what the row is when the lock goes decides the answer.
    const raced = async (during: (tx: Tx) => Promise<void>, id: string) => {
      let pending: Promise<Reply> | undefined
      await db().transaction(async (tx) => {
        await tx.select().from(media).where(eq(media.id, id)).for('update')
        pending = as(a)('DELETE', DATA_ROUTES.media(id))
        await new Promise((resolve) => setTimeout(resolve, 300)) // the call has read the row and waits at the delete
        await during(tx)
      })
      return pending!
    }
    const attachedMeanwhile = await uploaded(a, fx.webpVp8x(40, 30))
    const attached = await raced(async (tx) => {
      await tx.update(media).set({ attachedAt: new Date() }).where(eq(media.id, attachedMeanwhile.mediaId))
    }, attachedMeanwhile.mediaId)
    expect(attached.status).toBe(409)
    expect(await rowOf(attachedMeanwhile.mediaId)).toBeDefined()
    expect(app.blobs.keys()).toEqual([uploadKey(attachedMeanwhile.mediaId)])

    const goneMeanwhile = await uploaded(a, fx.webpVp8x(41, 30), { width: 41 })
    const gone = await raced(async (tx) => {
      await tx.delete(media).where(eq(media.id, goneMeanwhile.mediaId))
    }, goneMeanwhile.mediaId)
    expect(gone.status).toBe(404)
  })

  it('answers not_found to someone else and leaves the row and object', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    const other = await as(b)('DELETE', DATA_ROUTES.media(t.mediaId))
    expect(other.status).toBe(404)
    expect(await rowOf(t.mediaId)).toBeDefined()
    expect(app.blobs.keys()).toEqual([uploadKey(t.mediaId)])
    expect((await client(app)('DELETE', DATA_ROUTES.media(t.mediaId))).status).toBe(401)
    expect((await as(a)('DELETE', DATA_ROUTES.media(t.mediaId), undefined, { origin: null })).status).toBe(403)
  })

  it('refuses to discard an attached image (it goes with its post)', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    await attach(t.mediaId)
    const r: Reply = await as(a)('DELETE', DATA_ROUTES.media(t.mediaId))
    expect(r.status).toBe(409)
    expect(await rowOf(t.mediaId)).toBeDefined()
    expect(app.blobs.keys()).toEqual([uploadKey(t.mediaId)])
  })

  it('still answers 200 when the object delete throws, and leaves the row gone', async () => {
    const t = await uploaded(a, fx.webpVp8x(40, 30))
    const original = app.blobs.delete.bind(app.blobs)
    app.blobs.delete = async () => {
      throw new Error('S3 is down')
    }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect((await as(a)('DELETE', DATA_ROUTES.media(t.mediaId))).status).toBe(200)
      expect(log).toHaveBeenCalledWith('[api] media delete failed Error') // the name only, never the message
    } finally {
      app.blobs.delete = original
      log.mockRestore()
    }
    expect(await rowOf(t.mediaId)).toBeUndefined()
  })
})

