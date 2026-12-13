// Mentions and images in chat messages (PLAN RC.8, RC-spec §4, §6): real Better Auth, real sessions, the test database, a
// MemoryBlobStore and a recording publisher. The image read rule (the viewer's membership periods cover the message's
// `createdAt`), the attach rules (as IM.10), the cleanup on delete, and the mention alerts of messages.
import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES, type DirectSendResultWire, type MessageWire } from '../../../shared/chat-api.ts'
import { DATA_ROUTES, type NotificationWire } from '../../../shared/data-api.ts'
import { newId } from '../../../shared/domain/ids.ts'
import { mediaKey, thumbKey } from '../../../shared/rules/media.ts'
import type { ServerEvent } from '../../../shared/realtime/events.ts'
import { alertPrefs, conversationMembers, conversations, media, mentions, messageImages, messages, notifications, user } from '../../_db/schema.ts'
import { recordingPublisher } from '../../_realtime/publisher.ts'
import type { Hub } from '../../_realtime/hub.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { befriend } from '../../_test/factories.ts'
import { createTestApp, testEnv, type TestApp } from '../../_test/request.ts'
import { createDataRoutes } from './index.ts'
import { createRouter } from '../router.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let admin: Person, a: Person, b: Person, c: Person, d: Person
let as: (p: Person) => ReturnType<typeof client>
type TestHub = ReturnType<typeof recordingPublisher> & Pick<Hub, 'onlineFriends' | 'isMember'>
let rec: TestHub

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db, { hub: () => rec })
  ;[admin, a, b, c, d] = (await signUpCast(app, ['Owner Admin', 'Ava Author', 'Ben Reader', 'Cy Reader', 'Dee Reader'])) as [Person, Person, Person, Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await handle.db.delete(conversations)
  await handle.db.delete(media)
  await clearContent(handle.db)
  await handle.db.update(user).set({ banned: false })
  await app.blobs.delete(app.blobs.keys())
  rec = Object.assign(recordingPublisher(), { onlineFriends: async () => [] as string[], isMember: async () => true })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

const db = () => handle.db
const DAY = 86_400_000
const ago = (ms: number) => new Date(Date.now() - ms)

interface Seat {
  p: Person
  joinedAt?: Date
  leftAt?: Date | null
  muted?: boolean
}
/** A group written straight into the tables. Members joined a day ago unless said otherwise. */
async function group(name: string, seats: Seat[], createdAt = ago(DAY)): Promise<string> {
  const id = newId()
  await db().insert(conversations).values({ id, kind: 'group', name, createdBy: seats[0]!.p.id, createdAt })
  await db()
    .insert(conversationMembers)
    .values(
      seats.map((s, i) => ({
        id: newId(),
        conversationId: id,
        userId: s.p.id,
        role: i === 0 ? 'owner' : 'member',
        joinedAt: s.joinedAt ?? createdAt,
        leftAt: s.leftAt ?? null,
        muted: s.muted ?? false,
      })),
    )
  return id
}
/** Adds one more seat (a rejoin: a second row for the same person). */
const seat = (conversationId: string, p: Person, joinedAt: Date, leftAt: Date | null = null) =>
  db().insert(conversationMembers).values({ id: newId(), conversationId, userId: p.id, role: 'member', joinedAt, leftAt })

/** A ready, owned, unattached chat image with its object in the bucket. */
async function ready(p: Person, kind: 'message' | 'post' = 'message'): Promise<string> {
  const id = newId()
  await db().insert(media).values({ id, ownerId: p.id, kind, mime: 'image/webp', width: 40, height: 30, bytes: 1000, status: 'ready', thumb: 'unknown', isSeed: false })
  await app.blobs.put(mediaKey(id), new Uint8Array([1]), 'image/webp', 'unattached')
  return id
}
/** A message with images written straight into the tables (the images attached), at `createdAt`. */
async function putWithImage(conversationId: string, author: Person, createdAt: Date): Promise<{ messageId: string; mediaId: string }> {
  const messageId = newId()
  await db().insert(messages).values({ id: messageId, conversationId, authorId: author.id, clientId: messageId, body: 'look', createdAt })
  const mediaId = await ready(author)
  await db().update(media).set({ attachedAt: createdAt }).where(eq(media.id, mediaId))
  await db().insert(messageImages).values({ messageId, mediaId, position: 0 })
  return { messageId, mediaId }
}

/** A message written straight into the table (no images), at `createdAt`. */
async function put(conversationId: string, author: Person, createdAt: Date): Promise<string> {
  const id = newId()
  await db().insert(messages).values({ id, conversationId, authorId: author.id, clientId: id, body: 'text', createdAt })
  return id
}
const send = (p: Person, conversationId: string, body: unknown, clientId = newId()) =>
  as(p)<MessageWire>('POST', CHAT_ROUTES.messages(conversationId), { clientId, ...(typeof body === 'string' ? { body } : (body as object)) })
const sendDirect = (p: Person, to: Person, body: unknown, clientId = newId()) =>
  as(p)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: to.id, clientId, ...(typeof body === 'string' ? { body } : (body as object)) })
const read = (p: Person, mediaId: string, variant?: 'thumb') => app.dataFetch(DATA_ROUTES.media(mediaId, variant), { cookie: p.cookie })
const tok = (p: Person) => `<@${p.id}>`
const newEvents = () => rec.events.filter((e): e is Extract<ServerEvent, { t: 'message.new' }> => e.t === 'message.new')
const alerts = (p: Person) => db().select().from(notifications).where(and(eq(notifications.recipientId, p.id), eq(notifications.type, 'mention')))
const mentionRows = () => db().select().from(mentions).where(eq(mentions.sourceType, 'message'))
const rowOf = async (id: string) => (await db().select().from(media).where(eq(media.id, id)))[0]

// --- Images ---------------------------------------------------------------------------------------------------------------

describe('a message with images', () => {
  it.each([1, 2, 4])('sends %i image(s): attached in order, tagged, on the wire and in the event', async (n) => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const ids: string[] = []
    for (let i = 0; i < n; i++) ids.push(await ready(a))
    const res = await send(a, id, { images: ids.map((mediaId) => ({ mediaId })) })
    expect(res.status, res.text).toBe(200)
    expect(res.data.images).toEqual(ids.map((mediaId) => ({ mediaId, width: 40, height: 30, mime: 'image/webp' })))
    expect(res.data.body).toBeUndefined()
    const stored = await db().select().from(messageImages).where(eq(messageImages.messageId, res.data.id)).orderBy(messageImages.position)
    expect(stored.map((r) => r.mediaId)).toEqual(ids)
    for (const mediaId of ids) {
      expect((await rowOf(mediaId))!.attachedAt).toBeInstanceOf(Date)
      expect(app.blobs.stateOf(mediaKey(mediaId))).toBe('attached')
    }
    expect(newEvents().map((e) => e.message.images.length)).toEqual([n])
  })

  it('keeps one JS now: the images are attached at the instant the message is stamped', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const mediaId = await ready(a)
    const res = await send(a, id, { body: 'hi', images: [{ mediaId }] })
    expect((await rowOf(mediaId))!.attachedAt!.toISOString()).toBe(res.data.createdAt)
  })

  it('sends images in the first message of a direct conversation, together with text', async () => {
    await befriend(db(), a.id, b.id)
    const mediaId = await ready(a)
    const res = await sendDirect(a, b, { body: 'look', images: [{ mediaId }] })
    expect(res.status, res.text).toBe(200)
    expect(res.data.message).toMatchObject({ body: 'look', images: [{ mediaId }] })
    expect(app.blobs.stateOf(mediaKey(mediaId))).toBe('attached')
    expect((await read(b, mediaId)).status).toBe(302)
  })

  it('answers a retry of the same clientId with the stored message and does not attach again', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const mediaId = await ready(a)
    const clientId = newId()
    const first = await send(a, id, { images: [{ mediaId }] }, clientId)
    const again = await send(a, id, { images: [{ mediaId }] }, clientId)
    expect(again.status).toBe(200)
    expect(again.data).toEqual(first.data)
    expect(newEvents()).toHaveLength(1)
  })

  it('refuses 5 images and a duplicate (400), and a message with no content', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const five = await Promise.all([1, 2, 3, 4, 5].map(() => ready(a)))
    expect((await send(a, id, { images: five.map((mediaId) => ({ mediaId })) })).status).toBe(400)
    expect((await send(a, id, { images: [{ mediaId: five[0]! }, { mediaId: five[0]! }] })).status).toBe(400)
    expect((await send(a, id, { images: [] })).status).toBe(400)
    expect(await db().select().from(messages)).toHaveLength(0)
  })

  it.each([
    ['an image of a post (kind post)', async () => ready(a, 'post')],
    ['an image of someone else', async () => ready(b)],
    ['an image that does not exist', async () => newId()],
    [
      'an image that is pending',
      async () => {
        const mediaId = await ready(a)
        await db().update(media).set({ status: 'pending' }).where(eq(media.id, mediaId))
        return mediaId
      },
    ],
    [
      'an image of a post (kind post) that is already in a post',
      async () => {
        const mediaId = await ready(a, 'post')
        const post = await as(a)<{ id: string }>('POST', DATA_ROUTES.posts(), { type: 'image', images: [{ mediaId }] })
        expect(post.status, post.text).toBe(201)
        return mediaId
      },
    ],
    [
      'an image already in another message',
      async () => {
        const other = await group('Other', [{ p: a }, { p: c }])
        const mediaId = await ready(a)
        expect((await send(a, other, { images: [{ mediaId }] })).status).toBe(200)
        return mediaId
      },
    ],
    [
      'an unattached image that is older than the attach limit',
      async () => {
        const mediaId = await ready(a)
        await db().update(media).set({ createdAt: ago(23.5 * 3_600_000) }).where(eq(media.id, mediaId))
        return mediaId
      },
    ],
  ])('answers 400 invalid_input for %s, and stores and tags nothing, not even the good image next to it', async (_name, bad) => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const good = await ready(a)
    const wrong = await bad()
    const before = (await db().select().from(messages)).length
    const res = await send(a, id, { body: 'x', images: [{ mediaId: good }, { mediaId: wrong }] })
    expect(res.status, res.text).toBe(400)
    expect(res.error).toMatchObject({ code: 'invalid_input', reason: 'media_invalid' })
    expect((await db().select().from(messages)).length).toBe(before)
    expect((await rowOf(good))!.attachedAt).toBeNull()
    expect(app.blobs.stateOf(mediaKey(good))).toBe('unattached')
    expect(newEvents().length).toBe(before)
  })

  it('two sends racing for one image: one wins, the other is a 400 invalid_input (never a 500), and the image is in one message', async () => {
    const one = await group('One', [{ p: a }, { p: b }])
    const two = await group('Two', [{ p: a }, { p: c }])
    const mediaId = await ready(a)
    const replies = await Promise.all([send(a, one, { images: [{ mediaId }] }), send(a, two, { images: [{ mediaId }] })])
    expect(replies.map((r) => r.status).sort()).toEqual([200, 400])
    expect(replies.find((r) => r.status === 400)!.error).toMatchObject({ code: 'invalid_input', reason: 'media_invalid' })
    expect(await db().select().from(messageImages)).toHaveLength(1)
    expect(await db().select().from(messages)).toHaveLength(1)
  })

  it('answers uploads_paused (409) when no storage is configured, and stores nothing', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const mediaId = await ready(a)
    const routes = createDataRoutes({ db: () => db(), auth: () => app.auth, env: () => testEnv(), now: () => new Date() })
    const router = createRouter(routes, { allowedOrigins: () => ['http://localhost:5173'] })
    const res = await router(
      new Request('http://localhost:5173' + CHAT_ROUTES.messages(id), {
        method: 'POST',
        headers: { cookie: a.cookie, origin: 'http://localhost:5173', 'content-type': 'application/json' },
        body: JSON.stringify({ clientId: newId(), images: [{ mediaId }] }),
      }),
    )
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: { reason: string } }).error.reason).toBe('uploads_paused')
    expect(await db().select().from(messages)).toHaveLength(0)
    expect((await rowOf(mediaId))!.attachedAt).toBeNull()
  })

  it('leaves no message and an unattached row when tagging the objects fails, and answers a generic 500', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const mediaId = await ready(a)
    vi.spyOn(app.blobs, 'setStateTag').mockRejectedValueOnce(new Error('secret bucket detail'))
    const res = await send(a, id, { images: [{ mediaId }] })
    expect(res.status).toBe(500)
    expect(res.text).not.toContain('secret')
    expect(await db().select().from(messages)).toHaveLength(0)
    expect((await rowOf(mediaId))!.attachedAt).toBeNull()
    expect(newEvents()).toHaveLength(0)
  })

  it('refuses a former member and a stranger before it looks at the images', async () => {
    const id = await group('Project X', [{ p: a }, { p: b, joinedAt: ago(3 * DAY), leftAt: ago(DAY) }])
    const mediaId = await ready(b)
    expect((await send(b, id, { images: [{ mediaId }] })).error).toMatchObject({ code: 'forbidden', reason: 'not_member' })
    expect((await send(c, id, { images: [{ mediaId: await ready(c) }] })).status).toBe(404)
    expect((await rowOf(mediaId))!.attachedAt).toBeNull()
  })
})

// --- Reading chat images ------------------------------------------------------------------------------------------------------

describe('GET media/:id for a chat image (the membership-period rule)', () => {
  it('a member reads it, the original and the thumbnail; a stranger and a non-member admin get not_found', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const mediaId = await ready(a)
    expect((await send(a, id, { images: [{ mediaId }] })).status).toBe(200)
    for (const who of [a, b]) {
      const r = await read(who, mediaId)
      expect(r.status).toBe(302)
      expect(r.headers.get('location')).toContain(`/${mediaKey(mediaId)}?`)
      expect((await read(who, mediaId, 'thumb')).status).toBe(302)
    }
    for (const who of [c, admin]) {
      expect((await read(who, mediaId)).status).toBe(404)
      expect((await read(who, mediaId, 'thumb')).status).toBe(404)
    }
  })

  it('reads the image of a message from the period the viewer was in, and answers not_found for the gap and for a later joiner', async () => {
    const id = await group('Project X', [{ p: a }], ago(12 * DAY))
    // b: in from 10 days ago to 6 days ago, out until 3 days ago, in again; c joins only 2 days ago.
    await seat(id, b, ago(10 * DAY), ago(6 * DAY))
    await seat(id, b, ago(3 * DAY))
    await seat(id, c, ago(2 * DAY))
    const first = await putWithImage(id, a, ago(8 * DAY)) // b's first period
    const gap = await putWithImage(id, a, ago(4 * DAY)) // the gap: b was out
    const second = await putWithImage(id, a, ago(DAY)) // b's second period, c is in
    expect((await read(b, first.mediaId)).status).toBe(302)
    expect((await read(b, gap.mediaId)).status).toBe(404)
    expect((await read(b, second.mediaId)).status).toBe(302)
    expect((await read(c, first.mediaId)).status).toBe(404)
    expect((await read(c, gap.mediaId)).status).toBe(404)
    expect((await read(c, second.mediaId)).status).toBe(302)
    expect((await read(a, gap.mediaId)).status).toBe(302) // the author was in all along
  })

  it('a former member reads the images of their own period after they left, never of a later message', async () => {
    const id = await group('Project X', [{ p: a }], ago(6 * DAY))
    const left = ago(2 * DAY)
    await seat(id, b, ago(5 * DAY), left)
    const inPeriod = await putWithImage(id, a, ago(3 * DAY))
    const after = await putWithImage(id, a, ago(DAY))
    expect((await read(b, inPeriod.mediaId)).status).toBe(302)
    expect((await read(b, after.mediaId)).status).toBe(404)
  })

  it('edges: a message exactly at joinedAt is readable, exactly at leftAt it is not', async () => {
    const id = await group('Project X', [{ p: a }], ago(6 * DAY))
    const joined = new Date(Date.now() - 5 * DAY)
    const left = new Date(Date.now() - 2 * DAY)
    await seat(id, b, joined, left)
    const atJoin = await putWithImage(id, a, joined)
    const atLeave = await putWithImage(id, a, left)
    expect((await read(b, atJoin.mediaId)).status).toBe(302)
    expect((await read(b, atLeave.mediaId)).status).toBe(404)
  })

  it('shows an unattached chat image only to its owner, and a pending one to nobody', async () => {
    const mediaId = await ready(a)
    expect((await read(a, mediaId)).status).toBe(302)
    expect((await read(b, mediaId)).status).toBe(404)
    await db().update(media).set({ status: 'pending' }).where(eq(media.id, mediaId))
    expect((await read(a, mediaId)).status).toBe(404)
  })

  it('answers not_found for the image of a deleted message, even when its rows are still there', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const m = await putWithImage(id, a, ago(1000))
    expect((await read(b, m.mediaId)).status).toBe(302)
    await db().update(messages).set({ deletedAt: new Date() }).where(eq(messages.id, m.messageId))
    for (const who of [a, b]) expect((await read(who, m.mediaId)).status).toBe(404)
  })

  it('answers not_found for an attached chat image that belongs to no message', async () => {
    const mediaId = await ready(a)
    await db().update(media).set({ attachedAt: new Date() }).where(eq(media.id, mediaId))
    for (const who of [a, b]) expect((await read(who, mediaId)).status).toBe(404)
  })
})

// --- Deleting a message -------------------------------------------------------------------------------------------------------

describe('deleting a message with images', () => {
  it('removes the image rows, the media rows and, after the commit, the objects (original and thumbnail)', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const ids = [await ready(a), await ready(a)]
    await app.blobs.put(thumbKey(ids[0]!), new Uint8Array([2]), 'image/webp', 'unattached')
    const sent = await send(a, id, { body: 'look', images: ids.map((mediaId) => ({ mediaId })) })
    expect(sent.status).toBe(200)
    expect(app.blobs.keys()).toContain(mediaKey(ids[0]!))
    expect((await as(a)('DELETE', CHAT_ROUTES.message(sent.data.id))).status).toBe(204)
    expect(await db().select().from(messageImages)).toHaveLength(0)
    expect(await db().select().from(media)).toHaveLength(0)
    expect(app.blobs.keys()).toEqual([])
    expect((await read(b, ids[0]!)).status).toBe(404)
    // Repeating the delete changes nothing more.
    expect((await as(a)('DELETE', CHAT_ROUTES.message(sent.data.id))).status).toBe(204)
  })

  it('keeps the other messages images, and still deletes the row when the object delete fails (logged by name)', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const keep = await ready(a)
    const gone = await ready(a)
    await send(a, id, { images: [{ mediaId: keep }] })
    const second = await send(a, id, { images: [{ mediaId: gone }] })
    vi.spyOn(app.blobs, 'delete').mockRejectedValueOnce(new Error('secret bucket detail'))
    expect((await as(a)('DELETE', CHAT_ROUTES.message(second.data.id))).status).toBe(204)
    expect((await rowOf(gone))).toBeUndefined()
    expect((await rowOf(keep))).toBeDefined()
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('secret')
  })

  it('works without storage configured (the objects are left for media:orphans)', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const m = await putWithImage(id, a, ago(1000))
    const routes = createDataRoutes({ db: () => db(), auth: () => app.auth, env: () => testEnv(), now: () => new Date() })
    const router = createRouter(routes, { allowedOrigins: () => ['http://localhost:5173'] })
    const res = await router(
      new Request('http://localhost:5173' + CHAT_ROUTES.message(m.messageId), {
        method: 'DELETE',
        headers: { cookie: a.cookie, origin: 'http://localhost:5173' },
      }),
    )
    expect(res.status).toBe(204)
    expect(await rowOf(m.mediaId)).toBeUndefined()
  })
})

// --- Mentions ----------------------------------------------------------------------------------------------------------------

describe('@mentions in messages', () => {
  it('a member of the group gets one mention alert with the conversation and the message, even when the group is muted', async () => {
    const id = await group('Project X', [{ p: a }, { p: b, muted: true }])
    const res = await send(a, id, `hi ${tok(b)}`)
    expect(res.status).toBe(200)
    expect(res.data.body).toBe(`hi ${tok(b)}`)
    const rows = await alerts(b)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ conversationId: id, messageId: res.data.id, postId: null, commentId: null, actorIds: [a.id], readAt: null })
    expect(await mentionRows()).toMatchObject([{ sourceId: res.data.id, userId: b.id }])
    expect(await alerts(a)).toHaveLength(0)
    // The recipient's other tabs learn the new unread count.
    expect(rec.calls).toContainEqual({ op: 'publish', event: { t: 'alert.changed', unread: 1 }, recipientId: b.id })
  })

  it('the alert reaches the person in a direct conversation too, and nothing for a mention of yourself', async () => {
    await befriend(db(), a.id, b.id)
    const first = await sendDirect(a, b, `yo ${tok(b)} and ${tok(a)}`)
    expect(first.status, first.text).toBe(200)
    expect(await alerts(b)).toHaveLength(1)
    expect(await alerts(a)).toHaveLength(0)
  })

  it('a person who is not a member stays plain text: no token stored, no alert, no mention row', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const res = await send(a, id, `hi ${tok(c)} and ${tok(b)}`)
    expect(res.data.body).toBe(`hi @${(await handleOf(c))} and ${tok(b)}`)
    expect(res.data.body).not.toContain(tok(c))
    expect(await alerts(c)).toHaveLength(0)
    expect((await mentionRows()).map((r) => r.userId)).toEqual([b.id])
    // An id nobody has is plain text too.
    const unknown = await send(a, id, 'hello <@01ARZ3NDEKTSV4RRFFQ69G5FAV>')
    expect(unknown.data.body).toBe('hello @unknown')
  })

  it('a former member and a blocked member cannot be mentioned', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }, { p: c, joinedAt: ago(3 * DAY), leftAt: ago(DAY) }, { p: d }])
    await db().update(user).set({ banned: true }).where(eq(user.id, d.id))
    const res = await send(a, id, `${tok(b)} ${tok(c)} ${tok(d)}`)
    expect(res.data.body).toBe(`${tok(b)} @${await handleOf(c)} @${await handleOf(d)}`)
    expect(await alerts(c)).toHaveLength(0)
    expect(await alerts(d)).toHaveLength(0)
    expect(await alerts(b)).toHaveLength(1)
  })

  it('respects the Mentions preference: none when it is off', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    await db().update(alertPrefs).set({ mention: false }).where(eq(alertPrefs.userId, b.id))
    const res = await send(a, id, `hi ${tok(b)}`)
    expect(res.data.body).toContain(tok(b)) // still a mention in the text
    expect(await alerts(b)).toHaveLength(0)
  })

  it('keeps only the first 10 mentions and the text limit counts each as @handle', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const res = await send(a, id, Array.from({ length: 11 }, () => tok(b)).join(' '))
    expect(res.data.body!.match(/<@/g)).toHaveLength(10)
    expect(await alerts(b)).toHaveLength(1)
  })

  it('an edit that removes a mention removes the unread alert, one that adds a person alerts them once, a read alert stays', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }, { p: c }])
    const sent = await send(a, id, `hi ${tok(b)} ${tok(c)}`)
    const cAlert = (await alerts(c))[0]!
    await as(c)('POST', DATA_ROUTES.notificationRead(cAlert.id))
    const edited = await as(a)<MessageWire>('PATCH', CHAT_ROUTES.message(sent.data.id), { body: `hi ${tok(b)}` })
    expect(edited.status, edited.text).toBe(200)
    expect(await alerts(b)).toHaveLength(1) // kept: still mentioned, not alerted again
    expect(await alerts(c)).toHaveLength(1) // read: kept
    const again = await as(a)<MessageWire>('PATCH', CHAT_ROUTES.message(sent.data.id), { body: `no one ${tok(c)}` })
    expect(again.status).toBe(200)
    expect(await alerts(b)).toHaveLength(0) // unread: deleted
    expect((await mentionRows()).map((r) => r.userId)).toEqual([c.id])
    const removedAll = await as(a)<MessageWire>('PATCH', CHAT_ROUTES.message(sent.data.id), { body: 'plain', code: { text: 'x' } })
    expect(removedAll.status).toBe(200)
    expect(await mentionRows()).toHaveLength(0)
    const added = await as(a)<MessageWire>('PATCH', CHAT_ROUTES.message(sent.data.id), { body: `again ${tok(b)}` })
    expect(added.status).toBe(200)
    expect(await alerts(b)).toHaveLength(1)
    expect(await alerts(b)).toMatchObject([{ messageId: sent.data.id, conversationId: id }])
  })

  it('an edit may not mention someone who is not a member any more: the token becomes plain text', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const sent = await send(a, id, 'first')
    const edited = await as(a)<MessageWire>('PATCH', CHAT_ROUTES.message(sent.data.id), { body: `hi ${tok(c)}` })
    expect(edited.data.body).toBe(`hi @${await handleOf(c)}`)
    expect(await alerts(c)).toHaveLength(0)
  })

  it('an edit cannot mention a member who joined after the message was sent: plain text, no alert, no mention row', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const sent = await send(a, id, 'first')
    // c is added a minute after the message, still inside the 15-minute edit window.
    await seat(id, c, new Date(Date.parse(sent.data.createdAt) + 60_000))
    const edited = await as(a)<MessageWire>('PATCH', CHAT_ROUTES.message(sent.data.id), { body: `hi ${tok(c)} and ${tok(b)}` })
    expect(edited.status, edited.text).toBe(200)
    expect(edited.data.body).toBe(`hi @${await handleOf(c)} and ${tok(b)}`)
    expect(await alerts(c)).toHaveLength(0)
    expect((await mentionRows()).map((r) => r.userId)).toEqual([b.id])
  })

  it('an edit cannot mention someone who rejoined after the message fell in their gap, but may mention one who was in then', async () => {
    const MIN = 60_000
    const id = await group('Project X', [{ p: a }], ago(120 * MIN))
    await seat(id, b, ago(60 * MIN), ago(30 * MIN)) // b: in, out (the gap) ...
    await seat(id, b, ago(MIN)) // ... back a minute ago
    await seat(id, c, ago(60 * MIN), ago(3 * MIN)) // c: in until 3 minutes ago ...
    await seat(id, c, ago(MIN)) // ... back a minute ago
    const inGap = await put(id, a, ago(10 * MIN)) // b was out, c was in
    const edit = (text: string) => as(a)<MessageWire>('PATCH', CHAT_ROUTES.message(inGap), { body: text })
    const first = await edit(`hi ${tok(b)}`)
    expect(first.status, first.text).toBe(200)
    expect(first.data.body).toBe(`hi @${await handleOf(b)}`)
    expect(await alerts(b)).toHaveLength(0)
    expect(await mentionRows()).toHaveLength(0)
    const second = await edit(`hi ${tok(c)}`)
    expect(second.data.body).toBe(`hi ${tok(c)}`)
    expect(await alerts(c)).toHaveLength(1)
  })

  it('an edit that sets the stored text again changes nothing and publishes nothing', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const sent = await send(a, id, `hi ${tok(b)}`)
    rec.events.length = 0
    const same = await as(a)<MessageWire>('PATCH', CHAT_ROUTES.message(sent.data.id), { body: `hi ${tok(b)}` })
    expect(same.status).toBe(200)
    expect(rec.events).toEqual([])
    expect(await alerts(b)).toHaveLength(1)
  })

  it('deleting the message removes its mention rows and its unread alerts, and leaves read ones and other messages', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }, { p: c }])
    const doomed = await send(a, id, `hi ${tok(b)} ${tok(c)}`)
    const kept = await send(a, id, `again ${tok(b)}`)
    const read = (await alerts(c))[0]!
    await as(c)('POST', DATA_ROUTES.notificationRead(read.id))
    rec.calls.length = 0
    expect((await as(a)('DELETE', CHAT_ROUTES.message(doomed.data.id))).status).toBe(204)
    expect((await alerts(b)).map((r) => r.messageId)).toEqual([kept.data.id])
    expect((await alerts(c)).map((r) => r.id)).toEqual([read.id]) // read: stays
    expect((await mentionRows()).map((r) => r.sourceId)).toEqual([kept.data.id])
    // b's unread count changed (one alert went, one stays), and says so; c had read theirs: nothing changed for them.
    const changed = rec.calls.filter((c) => c.op === 'publish' && c.event.t === 'alert.changed')
    expect(changed).toEqual([{ op: 'publish', event: { t: 'alert.changed', unread: 1 }, recipientId: b.id }])
  })

  it('a rolled-back send leaves no alert', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const res = await send(a, id, { body: `hi ${tok(b)}`, images: [{ mediaId: newId() }] })
    expect(res.status).toBe(400)
    expect(await alerts(b)).toHaveLength(0)
    expect(await mentionRows()).toHaveLength(0)
    expect(rec.events).toEqual([])
  })
})

const handleOf = async (p: Person): Promise<string> => {
  const { profiles } = await import('../../_db/schema.ts')
  return (await db().select({ h: profiles.handle }).from(profiles).where(eq(profiles.userId, p.id)))[0]!.h
}

// --- The alert as the recipient lists it -----------------------------------------------------------------------------------

describe('GET notifications for a chat mention', () => {
  it('names the group, the conversation and the message; a direct conversation has no name', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const sent = await send(a, id, `hi ${tok(b)}`)
    await befriend(db(), a.id, c.id)
    const direct = await sendDirect(a, c, `yo ${tok(c)}`)
    const mine = await as(b)<NotificationWire[]>('GET', DATA_ROUTES.notifications())
    expect(mine.data).toMatchObject([{ type: 'mention', conversationId: id, messageId: sent.data.id, conversationName: 'Project X', actorIds: [a.id] }])
    const theirs = await as(c)<NotificationWire[]>('GET', DATA_ROUTES.notifications())
    expect(theirs.data).toHaveLength(1)
    expect(theirs.data[0]).toMatchObject({ type: 'mention', conversationId: direct.data.conversationId, messageId: direct.data.message.id })
    expect(theirs.data[0]!.conversationName).toBeUndefined()
  })

  it('the alert goes with its conversation when the last member leaves, and its unread recipient hears of it (alert.changed)', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    await send(a, id, `hi ${tok(b)}`)
    expect(await alerts(b)).toHaveLength(1)
    expect((await as(b)('DELETE', CHAT_ROUTES.member(id, b.id))).status).toBe(204)
    rec.calls.length = 0
    expect((await as(a)('DELETE', CHAT_ROUTES.member(id, a.id))).status).toBe(204) // the last one: the conversation is deleted
    expect(await db().select().from(conversations).where(eq(conversations.id, id))).toHaveLength(0)
    expect(await alerts(b)).toHaveLength(0)
    expect(rec.calls).toContainEqual({ op: 'publish', event: { t: 'alert.changed', unread: 0 }, recipientId: b.id })
  })
})
