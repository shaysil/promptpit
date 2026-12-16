// Conversation and message routes (PLAN RC.6, RC-spec "HTTP routes"): real Better Auth, real sessions, the test database. The
// events go to a recording publisher, except in "with a real hub", which runs the real hub with fake sockets.
import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES, type ConversationPageWire, type ConversationWire, type DirectSendResultWire, type MessagePageWire, type MessageWire } from '../../../shared/chat-api.ts'
import { newId } from '../../../shared/domain/ids.ts'
import { directKey } from '../../../shared/rules/chat.ts'
import { serverEventSchema, type ServerEvent } from '../../../shared/realtime/events.ts'
import {
  conversationMembers,
  conversations,
  friendships,
  media,
  messageImages,
  messages,
  posts,
  profiles,
  user,
} from '../../_db/schema.ts'
import { createChatServer } from '../repos/chat.ts'
import { createHub, type Hub, type HubLoaders, type SocketLike } from '../../_realtime/hub.ts'
import { recordingPublisher } from '../../_realtime/publisher.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { befriend } from '../../_test/factories.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let admin: Person, a: Person, b: Person, c: Person, d: Person
let as: (p: Person) => ReturnType<typeof client>

type TestHub = ReturnType<typeof recordingPublisher> & Pick<Hub, 'onlineFriends' | 'isMember'>
const makeRecorder = (): TestHub => Object.assign(recordingPublisher(), { onlineFriends: async () => [] as string[], isMember: async () => true })
let rec: TestHub
/** What the routes publish through: the recorder, a real hub or a throwing publisher, as a test chooses. */
let current: () => Pick<Hub, 'publish' | 'invalidateConversation' | 'invalidateUser' | 'closeUser' | 'closeSession' | 'onlineFriends' | 'isMember'>
/** When set, the routes' clock stands still there. */
let frozen: Date | undefined

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db, { now: () => frozen ?? new Date(), hub: () => current() })
  ;[admin, a, b, c, d] = (await signUpCast(app, ['Owner Admin', 'Ava Author', 'Ben Reader', 'Cy Reader', 'Dee Reader'])) as [Person, Person, Person, Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await handle.db.delete(conversations)
  await clearContent(handle.db)
  await handle.db.update(user).set({ banned: false })
  rec = makeRecorder()
  current = () => rec
  frozen = undefined
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

const db = () => handle.db
const DAY = 86_400_000
const ago = (ms: number) => new Date(Date.now() - ms)

// --- Fixtures ------------------------------------------------------------------------------------------------------------

interface Seat {
  p: Person
  joinedAt?: Date
  leftAt?: Date | null
  role?: 'owner' | 'member'
  muted?: boolean
}
/** A group written straight into the tables (RC.7 has the route). Members joined a day ago unless said otherwise. */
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
        role: s.role ?? (i === 0 ? 'owner' : 'member'),
        joinedAt: s.joinedAt ?? createdAt,
        leftAt: s.leftAt ?? null,
        muted: s.muted ?? false,
      })),
    )
  return id
}
/** A message written straight into the table. */
async function put(conversationId: string, author: Person | null, createdAt: Date, extra: Partial<typeof messages.$inferInsert> = {}): Promise<string> {
  const id = extra.id ?? newId()
  await db()
    .insert(messages)
    .values({ id, conversationId, authorId: author?.id ?? null, clientId: id, body: `m ${id.slice(-4)}`, createdAt, ...extra })
  await db().update(conversations).set({ lastMessageAt: createdAt }).where(eq(conversations.id, conversationId))
  return id
}
const send = (p: Person, conversationId: string, body: unknown, clientId = newId()) =>
  as(p)<MessageWire>('POST', CHAT_ROUTES.messages(conversationId), typeof body === 'string' ? { clientId, body } : { clientId, ...(body as object) })
const sendDirect = (p: Person, to: Person, body: unknown, clientId = newId()) =>
  as(p)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: to.id, clientId, ...(typeof body === 'string' ? { body } : (body as object)) })
const page = (p: Person, conversationId: string, q: { before?: string; after?: string } = {}) =>
  as(p)<MessagePageWire>('GET', CHAT_ROUTES.messages(conversationId, q))
const thread = (p: Person, conversationId: string) => as(p)<ConversationWire>('GET', CHAT_ROUTES.conversation(conversationId))
const list = (p: Person, cursor?: string) => as(p)<ConversationPageWire>('GET', CHAT_ROUTES.conversations(cursor))
const unreadCount = async (p: Person) => (await as(p)<{ count: number }>('GET', CHAT_ROUTES.unread())).data.count
const rowsOf = (conversationId: string) => db().select().from(messages).where(eq(messages.conversationId, conversationId))
const newEvents = () => rec.events.filter((e): e is Extract<ServerEvent, { t: 'message.new' }> => e.t === 'message.new')

// --- Visibility: a stranger and an admin are the same -----------------------------------------------------------------------

describe('a conversation the caller has no period in does not exist', () => {
  it('is not_found everywhere for a stranger and for an admin who is not a member', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const m = await put(id, b, ago(1000))
    for (const who of [c, admin]) {
      const calls = [
        await thread(who, id),
        await page(who, id),
        await send(who, id, 'hello'),
        await as(who)('PUT', CHAT_ROUTES.read(id), { messageId: m }),
        await as(who)('PATCH', CHAT_ROUTES.message(m), { body: 'x' }),
        await as(who)('DELETE', CHAT_ROUTES.message(m)),
      ]
      for (const r of calls) {
        expect(r.status, `${who.name} ${r.text}`).toBe(404)
        expect(r.error?.code).toBe('not_found')
      }
      expect((await list(who)).data.items).toEqual([])
      expect(await unreadCount(who)).toBe(0)
    }
    expect(await rowsOf(id)).toHaveLength(1)
    expect(rec.events).toEqual([])
  })

  it('an admin who is a member of the group cannot delete or edit another member message (not_found)', async () => {
    const id = await group('Project X', [{ p: a }, { p: admin }])
    const m = await put(id, a, ago(1000))
    expect((await as(admin)('DELETE', CHAT_ROUTES.message(m))).status).toBe(404)
    expect((await as(admin)('PATCH', CHAT_ROUTES.message(m), { body: 'x' })).status).toBe(404)
    expect((await rowsOf(id))[0]!.deletedAt).toBeNull()
  })

  it('needs a session', async () => {
    const res = await client(app)('GET', CHAT_ROUTES.conversations())
    expect(res.status).toBe(401)
  })
})

// --- The first send of a direct conversation ------------------------------------------------------------------------------

describe('POST conversations/direct/messages', () => {
  it('creates the conversation, both seats and the message in one stamp, and answers { conversationId, message }', async () => {
    await befriend(db(), a.id, b.id)
    expect((await as(a)('GET', CHAT_ROUTES.direct(b.id))).data).toBeNull()
    const res = await sendDirect(a, b, 'hi Ben')
    expect(res.status).toBe(200)
    expect(res.data.message).toMatchObject({ conversationId: res.data.conversationId, authorId: a.id, body: 'hi Ben', images: [] })
    const [conv] = await db().select().from(conversations)
    expect(conv).toMatchObject({ id: res.data.conversationId, kind: 'direct', directKey: directKey(a.id, b.id), createdBy: a.id })
    const seats = await db().select().from(conversationMembers).where(eq(conversationMembers.conversationId, conv!.id))
    expect(seats.map((s) => s.userId).sort()).toEqual([a.id, b.id].sort())
    const [m] = await rowsOf(conv!.id)
    // one JS `now`: a seat begins exactly when the first message was made, so the message is visible (joinedAt <= t).
    for (const s of seats) expect(s.joinedAt.getTime()).toBe(m!.createdAt.getTime())
    expect(conv!.lastMessageAt!.getTime()).toBe(m!.createdAt.getTime())
    expect((await page(b, conv!.id)).data.items.map((x) => x.id)).toEqual([m!.id])
    expect(((await as(b)('GET', CHAT_ROUTES.direct(a.id))) as { data: ConversationWire }).data.id).toBe(conv!.id)
  })

  it('a second first send finds the conversation; the retry of a clientId returns the stored message and publishes nothing', async () => {
    await befriend(db(), a.id, b.id)
    const clientId = newId()
    const first = await sendDirect(a, b, 'one', clientId)
    const before = rec.calls.length
    const again = await sendDirect(a, b, 'one', clientId)
    expect(again.status).toBe(200)
    expect(again.text).toBe(first.text)
    expect(rec.calls).toHaveLength(before)
    const second = await sendDirect(b, a, 'two')
    expect(second.data.conversationId).toBe(first.data.conversationId)
    expect(await db().select().from(conversations)).toHaveLength(1)
    expect(await db().select().from(conversationMembers)).toHaveLength(2)
  })

  it('refuses a person who is not a friend (not_friends), yourself, an unknown person, and creates nothing', async () => {
    const res = await sendDirect(a, b, 'hi')
    expect(res.status).toBe(403)
    expect(res.error).toMatchObject({ code: 'forbidden', reason: 'not_friends' })
    expect((await sendDirect(a, a, 'me')).status).toBe(400)
    expect((await sendDirect(a, { id: 'nobody' } as Person, 'x')).status).toBe(404)
    expect(await db().select().from(conversations)).toHaveLength(0)
    expect(rec.calls).toEqual([])
  })

  it('names a blocked person before a missing friendship (blocked)', async () => {
    await befriend(db(), a.id, b.id)
    await db().update(user).set({ banned: true }).where(eq(user.id, b.id))
    const res = await sendDirect(a, b, 'hi')
    expect(res.status).toBe(403)
    expect(res.error).toMatchObject({ code: 'forbidden', reason: 'blocked' })
    expect(await db().select().from(conversations)).toHaveLength(0)
  })

  it('a rate-limited first send leaves no conversation behind', async () => {
    await befriend(db(), a.id, b.id)
    const g = await group('Spam', [{ p: a }, { p: c }])
    for (let i = 0; i < 60; i++) await put(g, a, ago(10_000))
    const res = await sendDirect(a, b, 'one too many')
    expect(res.status).toBe(429)
    expect(await db().select().from(conversations).where(isNull(conversations.name))).toHaveLength(0)
  })

  it('two first sends at once, from both people: one conversation, two messages', async () => {
    await befriend(db(), a.id, b.id)
    const [x, y] = await Promise.all([sendDirect(a, b, 'from a'), sendDirect(b, a, 'from b')])
    expect([x.status, y.status]).toEqual([200, 200])
    expect(x.data.conversationId).toBe(y.data.conversationId)
    expect(await db().select().from(conversations)).toHaveLength(1)
    expect(await db().select().from(conversationMembers)).toHaveLength(2)
    expect(await db().select().from(messages)).toHaveLength(2)
    expect(newEvents()).toHaveLength(2)
  })

  it('a clientId that belongs to a group message is invalid_input, not a stored message', async () => {
    await befriend(db(), a.id, b.id)
    const g = await group('G', [{ p: a }, { p: c }])
    const clientId = newId()
    expect((await send(a, g, 'in the group', clientId)).status).toBe(200)
    const res = await sendDirect(a, b, 'in the direct', clientId)
    expect(res.status).toBe(400)
    expect(res.error?.code).toBe('invalid_input')
  })

  it('refuses an image that is not the sender\'s ready chat image (RC.8) and creates nothing', async () => {
    await befriend(db(), a.id, b.id)
    const res = await sendDirect(a, b, { body: 'look', images: [{ mediaId: newId() }] })
    expect(res.status).toBe(400)
    expect(res.error).toMatchObject({ code: 'invalid_input', reason: 'media_invalid' })
    expect(await db().select().from(conversations)).toHaveLength(0)
  })
})

// --- Sending into a conversation ----------------------------------------------------------------------------------------------

describe('POST conversations/:id/messages', () => {
  it('stores the message, moves last_message_at, answers the wire message and publishes one message.new after the commit', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const res = await send(a, id, { body: 'hello <@x>', code: { text: 'const x = 1', label: 'TS' } })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ conversationId: id, authorId: a.id, body: 'hello <@x>', code: { text: 'const x = 1', label: 'TS' }, images: [] })
    expect(res.data).not.toHaveProperty('editedAt')
    const [conv] = await db().select().from(conversations).where(eq(conversations.id, id))
    expect(conv!.lastMessageAt!.toISOString()).toBe(res.data.createdAt)
    expect(newEvents()).toHaveLength(1)
    expect(serverEventSchema.parse(newEvents()[0])).toMatchObject({ t: 'message.new', message: res.data })
  })

  it('one clientId twice at once: one row, one message.new, two identical 200 bodies', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const clientId = newId()
    const [x, y] = await Promise.all([send(a, id, 'once', clientId), send(a, id, 'once', clientId)])
    expect([x.status, y.status]).toEqual([200, 200])
    expect(x.text).toBe(y.text)
    expect(await rowsOf(id)).toHaveLength(1)
    expect(newEvents()).toHaveLength(1)
  })

  it('a retry after success returns the stored message (even with other text) and publishes nothing', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const clientId = newId()
    const first = await send(a, id, 'original', clientId)
    const calls = rec.calls.length
    const retry = await send(a, id, 'a different text', clientId)
    expect(retry.status).toBe(200)
    expect(retry.data.body).toBe('original')
    expect(retry.data.id).toBe(first.data.id)
    expect(rec.calls).toHaveLength(calls)
    expect(await rowsOf(id)).toHaveLength(1)
  })

  it('a clientId used in another conversation is invalid_input, and nothing is stored', async () => {
    const g1 = await group('One', [{ p: a }, { p: b }])
    const g2 = await group('Two', [{ p: a }, { p: b }])
    const clientId = newId()
    await send(a, g1, 'in one', clientId)
    const res = await send(a, g2, 'in two', clientId)
    expect(res.status).toBe(400)
    expect(res.error?.code).toBe('invalid_input')
    expect(await rowsOf(g2)).toHaveLength(0)
    // another person may use the same clientId
    expect((await send(b, g2, 'b has its own', clientId)).status).toBe(200)
  })

  it('a rolled-back send stores and publishes nothing, and the response is an error', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    // A trigger makes the last statement of the transaction (the update of last_message_at) fail after the insert.
    await db().$client.query(
      `create function pp_boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
       create trigger pp_boom before update on conversations for each row execute function pp_boom();`,
    )
    try {
      const res = await send(a, id, 'doomed')
      expect(res.status).toBe(500)
      expect(await rowsOf(id)).toHaveLength(0)
      expect(rec.calls).toEqual([])
    } finally {
      await db().$client.query('drop trigger pp_boom on conversations; drop function pp_boom();')
    }
  })

  it('a throwing publisher does not fail the request', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    current = () => ({
      ...makeRecorder(),
      publish: () => {
        throw new Error('socket exploded')
      },
    })
    expect((await send(a, id, 'still saved')).status).toBe(200)
    expect(await rowsOf(id)).toHaveLength(1)
  })

  it('the 61st message within a minute is rate_limited; a retry of a stored clientId at the limit is still 200', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const known = newId()
    await put(id, a, ago(10_000), { clientId: known, body: 'stored' })
    for (let i = 1; i < 60; i++) await put(id, a, ago(10_000))
    const res = await send(a, id, 'the 61st')
    expect(res.status).toBe(429)
    expect(res.error?.code).toBe('rate_limited')
    expect(await rowsOf(id)).toHaveLength(60)
    const retry = await send(a, id, 'stored', known)
    expect(retry.status).toBe(200)
    expect(retry.data.body).toBe('stored')
    expect((await send(b, id, 'b is fine')).status).toBe(200)
    // a minute later the window has moved on
    frozen = new Date(Date.now() + 61_000)
    expect((await send(a, id, 'later')).status).toBe(200)
  })

  it('refuses a person who left (not_member), but a retry of their stored clientId still answers', async () => {
    const id = await group('Project X', [{ p: a }, { p: b, joinedAt: ago(DAY), leftAt: ago(2000) }])
    const known = newId()
    await put(id, b, ago(5000), { clientId: known, body: 'before I left' })
    const res = await send(b, id, 'after I left')
    expect(res.status).toBe(403)
    expect(res.error).toMatchObject({ code: 'forbidden', reason: 'not_member' })
    expect((await send(b, id, 'x', known)).status).toBe(200)
    expect(await rowsOf(id)).toHaveLength(1)
  })

  it('after an unfriend the direct thread is readable but sending is not_friends, and readOnly says why', async () => {
    await befriend(db(), a.id, b.id)
    const first = await sendDirect(a, b, 'hi')
    const id = first.data.conversationId
    await db().delete(friendships)
    expect((await page(b, id)).status).toBe(200)
    expect((await thread(b, id)).data.readOnly).toBe('not_friends')
    const res = await send(b, id, 'still there?')
    expect(res.status).toBe(403)
    expect(res.error).toMatchObject({ code: 'forbidden', reason: 'not_friends' })
    await befriend(db(), a.id, b.id)
    expect((await thread(b, id)).data.readOnly).toBeUndefined()
    await db().update(user).set({ banned: true }).where(eq(user.id, a.id))
    expect((await thread(b, id)).data.readOnly).toBe('blocked')
    const blocked = await send(b, id, 'hello?')
    expect(blocked.error).toMatchObject({ code: 'forbidden', reason: 'blocked' })
  })

  it('refuses an empty message, extra fields, a bad clientId and an image that does not exist', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    for (const body of [{ clientId: newId() }, { clientId: newId(), body: '   ' }, { clientId: 'short', body: 'x' }, { clientId: newId(), body: 'x', authorId: b.id }, { clientId: newId(), body: 'x', images: [{ mediaId: newId() }] }]) {
      expect((await as(a)('POST', CHAT_ROUTES.messages(id), body)).status, JSON.stringify(body)).toBe(400)
    }
    expect(await rowsOf(id)).toHaveLength(0)
  })

  it('shares a post: the wire holds the post, and says it is gone after it is deleted', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const post = await as(b)<{ id: string }>('POST', '/api/data/posts', { type: 'text', caption: 'first line\nsecond line' })
    const res = await send(a, id, { sharedPostId: post.data.id })
    expect(res.status).toBe(200)
    expect(res.data.sharedPost).toMatchObject({ id: post.data.id, available: true, kind: 'text', firstLine: 'first line', author: { id: b.id } })
    await db().delete(posts)
    expect((await page(a, id)).data.items[0]!.sharedPost).toEqual({ id: post.data.id, available: false })
    expect((await send(a, id, { sharedPostId: 'nope' })).status).toBe(400)
  })

  it('shares a code post: the kind is code and the first line comes from the code', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const post = await as(b)<{ id: string }>('POST', '/api/data/posts', { type: 'code', code: 'const answer = 42\nconsole.log(answer)', language: 'ts' })
    const res = await send(a, id, { sharedPostId: post.data.id })
    expect(res.status).toBe(200)
    expect(res.data.sharedPost).toMatchObject({ id: post.data.id, available: true, kind: 'code', firstLine: 'const answer = 42', author: { id: b.id } })
  })
})

// --- Reading -------------------------------------------------------------------------------------------------------------------

describe('GET conversations/:id/messages', () => {
  it('pages of 30, oldest first, with hasMore, for the newest page, before and after', async () => {
    const id = await group('Long', [{ p: a }, { p: b }], ago(DAY))
    const ids: string[] = []
    for (let i = 0; i < 65; i++) ids.push(await put(id, i % 2 ? a : b, new Date(Date.now() - DAY + 60_000 + i * 1000)))
    const newest = (await page(a, id)).data
    expect(newest.items.map((m) => m.id)).toEqual(ids.slice(35))
    expect(newest.hasMore).toBe(true)
    const older = (await page(a, id, { before: newest.items[0]!.id })).data
    expect(older.items.map((m) => m.id)).toEqual(ids.slice(5, 35))
    expect(older.hasMore).toBe(true)
    const oldest = (await page(a, id, { before: older.items[0]!.id })).data
    expect(oldest.items.map((m) => m.id)).toEqual(ids.slice(0, 5))
    expect(oldest.hasMore).toBe(false)

    const caught = (await page(a, id, { after: ids[9]! })).data
    expect(caught.items.map((m) => m.id)).toEqual(ids.slice(10, 40))
    expect(caught.hasMore).toBe(true)
    const last = (await page(a, id, { after: ids[59]! })).data
    expect(last.items.map((m) => m.id)).toEqual(ids.slice(60))
    expect(last.hasMore).toBe(false)
    expect((await page(a, id, { after: ids[64]! })).data).toEqual({ items: [], hasMore: false })
    expect((await as(a)('GET', `${CHAT_ROUTES.messages(id)}?before=x&after=y`)).status).toBe(400)
  })

  it('a deleted message has no body or code and stays listed; a system line has no author', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    await put(id, null, ago(5000), { body: null, system: { kind: 'created', actorId: a.id } })
    const mine = await send(a, id, { body: 'secret', code: { text: 'x = 1' } })
    expect((await as(a)('DELETE', CHAT_ROUTES.message(mine.data.id))).status).toBe(204)
    const items = (await page(b, id)).data.items
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ system: { kind: 'created', actorId: a.id } })
    expect(items[0]).not.toHaveProperty('authorId')
    expect(items[1]).toMatchObject({ id: mine.data.id, authorId: a.id, images: [] })
    expect(items[1]).toHaveProperty('deletedAt')
    expect(items[1]).not.toHaveProperty('body')
    expect(items[1]).not.toHaveProperty('code')
    const [row] = await db().select().from(messages).where(eq(messages.id, mine.data.id))
    expect([row!.body, row!.codeText, row!.codeLabel]).toEqual([null, null, null])
  })

  it('a message with images reads them', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const m = await put(id, a, ago(5000))
    const mediaId = newId()
    await db().insert(media).values({ id: mediaId, ownerId: a.id, kind: 'message', mime: 'image/webp', width: 40, height: 30, bytes: 100, status: 'ready' })
    await db().insert(messageImages).values({ messageId: m, mediaId, position: 0 })
    expect((await page(b, id)).data.items[0]!.images).toEqual([{ mediaId, width: 40, height: 30, mime: 'image/webp' }])
  })

  it('a former member reads only their period, sees it as read-only, and cannot send', async () => {
    const joined = ago(3 * DAY)
    const left = ago(DAY)
    const id = await group('Project X', [{ p: a, joinedAt: ago(5 * DAY) }, { p: b, joinedAt: joined, leftAt: left }])
    const before = await put(id, a, new Date(joined.getTime() - 1000))
    const atJoin = await put(id, a, joined)
    const inside = await put(id, a, new Date(joined.getTime() + 1000))
    const atLeft = await put(id, a, left)
    const after = await put(id, a, ago(1000))
    expect((await page(b, id)).data.items.map((m) => m.id)).toEqual([atJoin, inside])
    expect((await page(a, id)).data.items.map((m) => m.id)).toEqual([before, atJoin, inside, atLeft, after])
    const t = (await thread(b, id)).data
    expect(t.readOnly).toBe('left')
    expect(t.lastMessageAt).toBe(new Date(joined.getTime() + 1000).toISOString())
    expect(t.preview).toEqual({ key: 'chat.preview.text', text: expect.stringContaining('m ') })
    expect(t.unread).toBe(0)
    expect(t.members.find((m) => m.userId === b.id)).toMatchObject({ active: false })
    expect((await send(b, id, 'hello')).error).toMatchObject({ code: 'forbidden', reason: 'not_member' })
    expect(await unreadCount(b)).toBe(0)
  })

  it('a person who rejoined sees both periods and never the gap', async () => {
    const t0 = ago(10 * DAY)
    const id = await group('Project X', [{ p: a, joinedAt: t0 }])
    const j1 = new Date(t0.getTime() + DAY)
    const l1 = new Date(t0.getTime() + 2 * DAY)
    const j2 = new Date(t0.getTime() + 4 * DAY)
    await db().insert(conversationMembers).values([
      { id: newId(), conversationId: id, userId: b.id, role: 'member', joinedAt: j1, leftAt: l1 },
      { id: newId(), conversationId: id, userId: b.id, role: 'member', joinedAt: j2 },
    ])
    const m1 = await put(id, a, new Date(j1.getTime() + 1000))
    await put(id, a, new Date(l1.getTime() + 1000)) // the gap
    const m2 = await put(id, a, j2)
    const m3 = await put(id, a, ago(1000))
    expect((await page(b, id)).data.items.map((m) => m.id)).toEqual([m1, m2, m3])
    expect((await thread(b, id)).data.members.filter((m) => m.userId === b.id)).toHaveLength(1)
  })
})

describe('GET conversations/:id', () => {
  it('answers the conversation with members (former ones who overlapped included), the role and the preview', async () => {
    const joined = ago(5 * DAY)
    const id = await group('Project X', [
      { p: a, joinedAt: joined },
      { p: b, joinedAt: joined },
      { p: c, joinedAt: ago(4 * DAY), leftAt: ago(3 * DAY) },
      { p: d, joinedAt: ago(10 * DAY), leftAt: ago(9 * DAY) }, // left before a (the first seat here) existed
    ])
    await put(id, b, ago(2 * DAY), { body: 'hi <@' + a.id + '>' })
    const t = (await thread(b, id)).data
    expect(t).toMatchObject({ id, kind: 'group', name: 'Project X', myRole: 'member', unread: 0, muted: false })
    expect(t.members.map((m) => [m.userId, m.active])).toEqual([[a.id, true], [b.id, true], [c.id, false]])
    expect(t.members[0]).toMatchObject({ role: 'owner', blocked: false, user: { id: a.id } })
    expect(t.avatars.map((u) => u.id)).toEqual([a.id])
    const handle = (await db().select().from(profiles).where(eq(profiles.userId, a.id)))[0]!.handle
    expect(t.preview).toEqual({ key: 'chat.preview.text', text: `hi @${handle}` })
    // a blocked account is deleted-on-sight by findSession when it calls, so block the one who never calls
    await db().update(user).set({ banned: true }).where(eq(user.id, c.id))
    expect((await thread(b, id)).data.members.find((m) => m.userId === c.id)).toMatchObject({ blocked: true })
    expect((await thread(a, id)).data.myRole).toBe('owner')
  })

  it('a group avatar list has at most two people', async () => {
    const id = await group('Big', [{ p: a }, { p: b }, { p: c }, { p: d }, { p: admin }])
    await put(id, b, ago(1000))
    expect((await thread(a, id)).data.avatars).toHaveLength(2)
  })

  it('names the people of a system preview', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    await put(id, null, ago(1000), { body: null, system: { kind: 'added', actorId: a.id, targetIds: [b.id] } })
    const t = (await thread(b, id)).data
    expect(t.preview.key).toBe('chat.preview.system')
    expect(t.preview.users?.map((u) => u.id)).toEqual([a.id, b.id])
  })
})

describe('GET conversations (the list)', () => {
  it('lists newest activity first, 20 a page, with unread, preview, other and avatars', async () => {
    await befriend(db(), a.id, b.id)
    const direct = (await sendDirect(a, b, 'older')).data.conversationId
    const groups: string[] = []
    for (let i = 0; i < 21; i++) {
      const g = await group(`G${i}`, [{ p: a }, { p: c }], ago(DAY))
      await put(g, c, new Date(Date.now() - 100_000 + i * 1000))
      groups.push(g)
    }
    await put(direct, b, new Date(Date.now() + 1000)) // after the seats began
    const first = (await list(a)).data
    expect(first.items).toHaveLength(20)
    expect(first.items[0]).toMatchObject({ id: direct, kind: 'direct', unread: 1, muted: false, other: { id: b.id }, preview: { key: 'chat.preview.text' } })
    expect(first.items[0]!.avatars.map((u) => u.id)).toEqual([b.id])
    expect(first.items[1]).toMatchObject({ id: groups[20], name: 'G20', unread: 1 })
    expect(first.nextCursor).toBeTypeOf('string')
    const second = (await list(a, first.nextCursor)).data
    expect(second.items.map((r) => r.id)).toEqual([groups[1], groups[0]])
    expect(second).not.toHaveProperty('nextCursor')
    expect((await as(a)('GET', CHAT_ROUTES.conversations('!!!'))).status).toBe(400)
  })

  it('shows a conversation the person left, sorted by when they left, with nothing unread', async () => {
    const g = await group('Gone', [{ p: a }, { p: b, joinedAt: ago(3 * DAY), leftAt: ago(2 * DAY) }])
    const seen = ago(2 * DAY + 5000)
    await put(g, a, seen)
    await put(g, a, ago(1000))
    const recent = await group('Recent', [{ p: b }, { p: c }])
    await put(recent, c, ago(1500))
    const rows = (await list(b)).data.items
    expect(rows.map((r) => r.id)).toEqual([recent, g])
    expect(rows[1]).toMatchObject({ unread: 0, lastMessageAt: seen.toISOString() })
  })

  it('says why a row is read-only, the same as the thread does: left, blocked, not_friends, and nothing while the caller can send', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    await befriend(db(), a.id, d.id)
    const toB = (await sendDirect(a, b, 'hi b')).data.conversationId
    const toC = (await sendDirect(a, c, 'hi c')).data.conversationId
    const toD = (await sendDirect(a, d, 'hi d')).data.conversationId
    const open = await group('Open', [{ p: a }, { p: b }])
    const gone = await group('Gone', [{ p: b }, { p: a, joinedAt: ago(2 * DAY), leftAt: ago(DAY) }])
    const readOnlyOf = async () => Object.fromEntries((await list(a)).data.items.map((r) => [r.id, r.readOnly]))
    expect(await readOnlyOf()).toEqual({ [toB]: undefined, [toC]: undefined, [toD]: undefined, [open]: undefined, [gone]: 'left' })
    // c is no longer a friend, d's account is blocked: each row says so, and agrees with GET conversations/:id.
    await db().delete(friendships).where(or(eq(friendships.userA, c.id), eq(friendships.userB, c.id)))
    await db().update(user).set({ banned: true }).where(eq(user.id, d.id))
    expect(await readOnlyOf()).toEqual({ [toB]: undefined, [toC]: 'not_friends', [toD]: 'blocked', [open]: undefined, [gone]: 'left' })
    for (const id of [toB, toC, toD, open, gone]) expect((await thread(a, id)).data.readOnly).toBe((await readOnlyOf())[id])
  })

  it('marks a direct row online from the hub, both ways of the presence rule being the hub own', async () => {
    await befriend(db(), a.id, b.id)
    await sendDirect(a, b, 'hi')
    current = () => ({ ...makeRecorder(), onlineFriends: async () => [b.id] })
    expect((await list(a)).data.items[0]!.online).toBe(true)
    expect((await as(a)<{ online: string[] }>('GET', CHAT_ROUTES.presence())).data).toEqual({ online: [b.id] })
    current = () => ({ ...makeRecorder(), onlineFriends: async () => [] })
    expect((await list(a)).data.items[0]!.online).toBe(false)
  })
})

// --- Unread and reading ---------------------------------------------------------------------------------------------------------

describe('unread and PUT conversations/:id/read', () => {
  it('counts others messages after the last read, not mine, not deleted, not system lines; muted is out of the badge only', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }, { p: c }])
    const m1 = await put(id, b, ago(5000))
    await put(id, b, ago(4000))
    await put(id, a, ago(3000)) // mine
    const gone = await put(id, c, ago(2000))
    await put(id, null, ago(1500), { body: null, system: { kind: 'added', actorId: b.id, targetIds: [c.id] } })
    await db().update(messages).set({ deletedAt: new Date(), body: null }).where(eq(messages.id, gone))
    expect((await list(a)).data.items[0]!.unread).toBe(2)
    expect(await unreadCount(a)).toBe(1)

    expect((await as(a)('PUT', CHAT_ROUTES.read(id), { messageId: m1 })).status).toBe(204)
    expect((await list(a)).data.items[0]!.unread).toBe(1)
    await db().update(conversationMembers).set({ muted: true }).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, a.id)))
    expect(await unreadCount(a)).toBe(0)
    expect((await list(a)).data.items[0]).toMatchObject({ unread: 1, muted: true })
  })

  it('moves forward only: an older id changes nothing and publishes nothing', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const m1 = await put(id, b, ago(5000))
    const m2 = await put(id, b, ago(4000))
    const stored = async () => (await db().select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, a.id))))[0]!.lastReadMessageId
    await as(a)('PUT', CHAT_ROUTES.read(id), { messageId: m2 })
    expect(await stored()).toBe(m2)
    expect(rec.events.filter((e) => e.t === 'read')).toEqual([{ t: 'read', conversationId: id, userId: a.id, messageId: m2 }])
    expect((await as(a)('PUT', CHAT_ROUTES.read(id), { messageId: m1 })).status).toBe(204)
    expect(await stored()).toBe(m2)
    expect(rec.events.filter((e) => e.t === 'read')).toHaveLength(1)
  })

  it('refuses a message that is not in this conversation or not visible to the caller', async () => {
    const id = await group('Project X', [{ p: a }, { p: b, joinedAt: ago(DAY) }])
    const other = await group('Other', [{ p: a }, { p: c }])
    const foreign = await put(other, c, ago(1000))
    const early = await put(id, a, ago(2 * DAY))
    expect((await as(b)('PUT', CHAT_ROUTES.read(id), { messageId: foreign })).status).toBe(404)
    expect((await as(b)('PUT', CHAT_ROUTES.read(id), { messageId: early })).status).toBe(404)
    expect((await as(b)('PUT', CHAT_ROUTES.read(id), { messageId: '' })).status).toBe(400)
  })

  it('reading after a rejoin keeps the first period read', async () => {
    const t0 = ago(10 * DAY)
    const id = await group('Project X', [{ p: a, joinedAt: t0 }])
    await db().insert(conversationMembers).values([
      { id: newId(), conversationId: id, userId: b.id, role: 'member', joinedAt: t0, leftAt: new Date(t0.getTime() + DAY), lastReadMessageId: null },
    ])
    const old = await put(id, a, new Date(t0.getTime() + 1000))
    await db().update(conversationMembers).set({ lastReadMessageId: old }).where(eq(conversationMembers.userId, b.id))
    await db().insert(conversationMembers).values({ id: newId(), conversationId: id, userId: b.id, role: 'member', joinedAt: new Date(t0.getTime() + 5 * DAY) })
    await put(id, a, ago(1000))
    expect((await thread(b, id)).data.unread).toBe(1)
  })
})

// --- Editing and deleting -----------------------------------------------------------------------------------------------------------

describe('PATCH and DELETE messages/:id', () => {
  const edit = (p: Person, id: string, body: unknown) => as(p)<MessageWire>('PATCH', CHAT_ROUTES.message(id), body)

  it('edits text within 15 minutes (900,000 ms), marks it edited and publishes message.edited', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    frozen = new Date()
    const sent = await send(a, id, 'first draft')
    frozen = new Date(frozen.getTime() + 900_000)
    const res = await edit(a, sent.data.id, { body: '  fixed  ' })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ id: sent.data.id, body: 'fixed', editedAt: frozen.toISOString() })
    expect(rec.events.at(-1)).toMatchObject({ t: 'message.edited', message: { id: sent.data.id, body: 'fixed' } })
  })

  it('refuses an edit 900,001 ms after the message (edit_window)', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    frozen = new Date()
    const sent = await send(a, id, 'first draft')
    frozen = new Date(frozen.getTime() + 900_001)
    const res = await edit(a, sent.data.id, { body: 'too late' })
    expect(res.status).toBe(403)
    expect(res.error).toMatchObject({ code: 'forbidden', reason: 'edit_window' })
    expect((await rowsOf(id))[0]!.body).toBe('first draft')
  })

  it('another member editing is not_found; so is a system line, a deleted message and an unknown id', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const m = await put(id, a, ago(1000))
    const sys = await put(id, null, ago(900), { body: null, system: { kind: 'created', actorId: a.id } })
    const dead = await put(id, a, ago(800))
    await as(a)('DELETE', CHAT_ROUTES.message(dead))
    for (const [who, target] of [[b, m], [a, sys], [a, dead], [a, 'nope']] as const) {
      const res = await edit(who, target, { body: 'x' })
      expect(res.status, `${who.name} ${target}`).toBe(404)
    }
    expect((await as(b)('DELETE', CHAT_ROUTES.message(m))).status).toBe(404)
    expect((await as(a)('DELETE', CHAT_ROUTES.message(sys))).status).toBe(404)
    expect(rec.events).toHaveLength(1) // the delete of `dead`
  })

  it("'' removes the text, but not when nothing would be left (invalid_input); the merged message decides", async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const textOnly = await send(a, id, 'only text')
    const bad = await edit(a, textOnly.data.id, { body: '' })
    expect(bad.status).toBe(400)
    expect(bad.error?.code).toBe('invalid_input')
    expect((await edit(a, textOnly.data.id, { body: '   ' })).status).toBe(400)

    const both = await send(a, id, { body: 'text', code: { text: 'x = 1', label: 'Py' } })
    const noText = await edit(a, both.data.id, { body: '' })
    expect(noText.status).toBe(200)
    expect(noText.data).not.toHaveProperty('body')
    expect(noText.data.code).toEqual({ text: 'x = 1', label: 'Py' })
    expect((await edit(a, both.data.id, { code: { text: '  ' } })).status).toBe(400) // nothing left now
    const back = await edit(a, both.data.id, { body: 'back', code: { text: '' } })
    expect(back.status).toBe(200)
    expect(back.data).toMatchObject({ body: 'back' })
    expect(back.data).not.toHaveProperty('code')
    const row = (await db().select().from(messages).where(eq(messages.id, both.data.id)))[0]!
    expect([row.body, row.codeText, row.codeLabel]).toEqual(['back', null, null])
    expect((await as(a)('PATCH', CHAT_ROUTES.message(both.data.id), {})).status).toBe(400)
  })

  it('a message that holds a shared post or images keeps content when its text goes', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const post = await as(b)<{ id: string }>('POST', '/api/data/posts', { type: 'text', caption: 'a post' })
    const shared = await send(a, id, { body: 'look', sharedPostId: post.data.id })
    const res = await edit(a, shared.data.id, { body: '' })
    expect(res.status).toBe(200)
    expect(res.data.sharedPost).toMatchObject({ available: true })
  })

  it('saving what is stored changes nothing: no editedAt, no event', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const sent = await send(a, id, 'same')
    const calls = rec.calls.length
    const res = await edit(a, sent.data.id, { body: 'same' })
    expect(res.status).toBe(200)
    expect(res.data).not.toHaveProperty('editedAt')
    expect(rec.calls).toHaveLength(calls)
  })

  it('a person who left is read-only: neither edit nor delete of their own message (not_member)', async () => {
    const id = await group('Project X', [{ p: a }, { p: b, leftAt: ago(1000) }])
    const m = await put(id, b, ago(DAY / 2))
    expect((await edit(b, m, { body: 'x' })).error).toMatchObject({ code: 'forbidden', reason: 'not_member' })
    const del = await as(b)('DELETE', CHAT_ROUTES.message(m))
    expect(del.status).toBe(403)
    expect(del.error).toMatchObject({ code: 'forbidden', reason: 'not_member' })
    expect((await rowsOf(id))[0]!.deletedAt).toBeNull()
    expect(rec.events).toEqual([])
  })

  it('deleting hides the content for everyone, removes the image rows, publishes message.deleted once and is repeatable', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const m = await put(id, a, ago(5000), { codeText: 'x', codeLabel: 'L' })
    const mediaId = newId()
    await db().insert(media).values({ id: mediaId, ownerId: a.id, kind: 'message', mime: 'image/webp', width: 4, height: 4, bytes: 10, status: 'ready' })
    await db().insert(messageImages).values({ messageId: m, mediaId, position: 0 })
    expect((await as(a)('DELETE', CHAT_ROUTES.message(m))).status).toBe(204)
    expect((await as(a)('DELETE', CHAT_ROUTES.message(m))).status).toBe(204)
    expect(rec.events).toEqual([{ t: 'message.deleted', conversationId: id, id: m }])
    expect(await db().select().from(messageImages)).toHaveLength(0)
    expect((await page(b, id)).data.items[0]).toMatchObject({ id: m, images: [], deletedAt: expect.any(String) })
    expect((await thread(b, id)).data.preview).toEqual({ key: 'chat.preview.deleted' })
  })
})

describe('GET conversations/direct and unread', () => {
  it('direct is null for nobody, yourself and a stranger; the unread route is not taken as an id', async () => {
    await befriend(db(), a.id, b.id)
    expect((await as(a)('GET', CHAT_ROUTES.direct(a.id))).data).toBeNull()
    expect((await as(a)('GET', CHAT_ROUTES.direct(c.id))).data).toBeNull()
    expect((await as(a)('GET', CHAT_ROUTES.direct('nobody'))).data).toBeNull()
    expect((await as(a)('GET', '/api/data/conversations/direct')).status).toBe(400)
    expect(await unreadCount(a)).toBe(0)
  })

  it('a stranger cannot find a direct conversation of two others', async () => {
    await befriend(db(), a.id, b.id)
    await sendDirect(a, b, 'private')
    expect((await as(c)('GET', CHAT_ROUTES.direct(a.id))).data).toBeNull()
    expect((await as(admin)('GET', CHAT_ROUTES.direct(b.id))).data).toBeNull()
  })
})

// --- With the real hub ----------------------------------------------------------------------------------------------------------------

describe('with a real hub', () => {
  function fakeSocket(): SocketLike & { got(): ServerEvent[] } {
    const sent: string[] = []
    return { send: (s) => void sent.push(s), close: () => {}, got: () => sent.map((s) => JSON.parse(s) as ServerEvent) }
  }
  const loaders: HubLoaders = {
    members: async (id) =>
      (await db().select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, id), isNull(conversationMembers.leftAt)))).map((r) => ({
        userId: r.userId,
        joinedAt: r.joinedAt.toISOString(),
      })),
    friends: async (id) =>
      (await db().select().from(friendships)).filter((f) => f.userA === id || f.userB === id).map((f) => (f.userA === id ? f.userB : f.userA)),
    showsOnline: async (id) => (await db().select().from(profiles).where(eq(profiles.userId, id)))[0]?.showOnline ?? false,
    blocked: async (id) => (await db().select().from(user).where(eq(user.id, id)))[0]?.banned === true,
  }
  const EXPIRES = new Date(Date.now() + DAY)

  it('delivers a send to the members (the author tabs too) and to nobody else, a former member with an open socket included', async () => {
    const hub = createHub(loaders)
    current = () => hub
    const id = await group('Project X', [{ p: a }, { p: b }, { p: d, leftAt: ago(1000) }])
    const tabs = { a1: fakeSocket(), a2: fakeSocket(), b: fakeSocket(), c: fakeSocket(), d: fakeSocket() }
    hub.add(a.id, 'sa1', tabs.a1, EXPIRES)
    hub.add(a.id, 'sa2', tabs.a2, EXPIRES)
    hub.add(b.id, 'sb', tabs.b, EXPIRES)
    hub.add(c.id, 'sc', tabs.c, EXPIRES)
    hub.add(d.id, 'sd', tabs.d, EXPIRES)
    await hub.idle()
    for (const s of Object.values(tabs)) s.got().length = 0
    const sentOnes = () => Object.fromEntries(Object.entries(tabs).map(([k, s]) => [k, s.got().filter((e) => e.t === 'message.new').length]))

    const res = await send(a, id, 'hello')
    await hub.idle()
    expect(sentOnes()).toEqual({ a1: 1, a2: 1, b: 1, c: 0, d: 0 })

    // a retry publishes nothing more
    await send(a, id, 'hello', res.data.clientId)
    await hub.idle()
    expect(sentOnes()).toEqual({ a1: 1, a2: 1, b: 1, c: 0, d: 0 })

    // the first send of a direct conversation reaches the other person at once (the member cache was invalidated first)
    await befriend(db(), a.id, c.id)
    await sendDirect(a, c, 'hi Cy')
    await hub.idle()
    expect(sentOnes()).toMatchObject({ c: 1 })
    hub.closeAll()
  })

  it('GET presence lists the online friends the hub names', async () => {
    const hub = createHub(loaders)
    current = () => hub
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    hub.add(b.id, 'sb', fakeSocket(), EXPIRES)
    hub.add(a.id, 'sa', fakeSocket(), EXPIRES)
    await hub.idle()
    expect((await as(a)<{ online: string[] }>('GET', CHAT_ROUTES.presence())).data).toEqual({ online: [b.id] })
    await db().update(profiles).set({ showOnline: false }).where(eq(profiles.userId, b.id))
    hub.invalidateUser(b.id)
    expect((await as(a)<{ online: string[] }>('GET', CHAT_ROUTES.presence())).data).toEqual({ online: [] })
    await db().update(profiles).set({ showOnline: true })
    hub.closeAll()
  })

  it('without a hub the presence list is empty and the list has no online flag', async () => {
    const quiet = createTestApp(db(), {})
    await befriend(db(), a.id, b.id)
    const noHub = client(quiet, a.cookie)
    expect((await noHub<{ online: string[] }>('GET', CHAT_ROUTES.presence())).data).toEqual({ online: [] })
  })
})

// --- Review fixes (RC.6 round 2) ----------------------------------------------------------------------------------------------

const asUser = (p: Person) => ({ userId: p.id, email: p.email, role: 'member' as const })

describe('a message is stamped inside the lock and never before the seats it needs', () => {
  it('the loser of a first-send race (an earlier clock) is still visible to both people', async () => {
    await befriend(db(), a.id, b.id)
    const t2 = new Date()
    const t1 = new Date(t2.getTime() - 5000)
    const winner = createChatServer(db(), { now: () => t2 })
    const loser = createChatServer(db(), { now: () => t1 })
    const first = await winner.sendDirect(asUser(a), { userId: b.id, clientId: newId(), body: 'winner' })
    const second = await loser.sendDirect(asUser(b), { userId: a.id, clientId: newId(), body: 'loser' })
    expect(second.conversationId).toBe(first.conversationId)
    const seats = await db().select().from(conversationMembers)
    for (const s of seats) expect(Date.parse(second.message.createdAt)).toBeGreaterThanOrEqual(s.joinedAt.getTime())
    const ids = [first.message.id, second.message.id]
    expect((await page(a, first.conversationId)).data.items.map((m) => m.id)).toEqual(ids)
    expect((await page(b, first.conversationId)).data.items.map((m) => m.id)).toEqual(ids)
  })

  it('a send into a conversation whose seat begins later than this clock is stamped at the seat, and visible', async () => {
    const id = await group('Project X', [{ p: a, joinedAt: new Date(Date.now() + 60_000) }, { p: b }])
    const res = await send(a, id, 'early')
    expect(res.status).toBe(200)
    expect(Date.parse(res.data.createdAt)).toBeGreaterThanOrEqual(Date.now() + 50_000)
    expect((await page(a, id)).data.items.map((m) => m.id)).toEqual([res.data.id])
  })
})

describe('a read-only or newer caller never learns what happened after their periods', () => {
  it('a former member sees neither later members (members list, avatars) nor their read marks', async () => {
    const id = await group('Project X', [
      { p: a, joinedAt: ago(5 * DAY) },
      { p: b, joinedAt: ago(5 * DAY), leftAt: ago(3 * DAY) },
      { p: c, joinedAt: ago(DAY) }, // joined after b left
    ])
    const early = await put(id, a, ago(4 * DAY))
    const late = await put(id, a, ago(2 * DAY)) // after b left
    await db().update(conversationMembers).set({ lastReadMessageId: late }).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, c.id)))
    await db().update(conversationMembers).set({ lastReadMessageId: early }).where(and(eq(conversationMembers.conversationId, id), inArray(conversationMembers.userId, [a.id, b.id])))

    const t = (await thread(b, id)).data
    expect(t.members.map((m) => m.userId)).toEqual([a.id, b.id])
    // other people's read marks are not shown to someone who left; their own is
    expect(t.members.find((m) => m.userId === a.id)).toMatchObject({ active: true })
    expect(t.members.find((m) => m.userId === a.id)).not.toHaveProperty('lastReadMessageId')
    expect(t.members.find((m) => m.userId === b.id)).toMatchObject({ lastReadMessageId: early })
    expect(t.avatars.map((u) => u.id)).toEqual([a.id])
    const row = (await list(b)).data.items[0]!
    expect(row.avatars.map((u) => u.id)).toEqual([a.id])
    expect(JSON.stringify(t)).not.toContain(c.id)
    expect(JSON.stringify(row)).not.toContain(c.id)
  })

  it('an active caller does not see a read mark that points at a message from before they joined', async () => {
    const id = await group('Project X', [{ p: a, joinedAt: ago(5 * DAY) }, { p: c, joinedAt: ago(DAY) }])
    const before = await put(id, a, ago(4 * DAY))
    const after = await put(id, a, ago(DAY / 2))
    await db().update(conversationMembers).set({ lastReadMessageId: before }).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, a.id)))
    const t = (await thread(c, id)).data
    expect(t.members.find((m) => m.userId === a.id)).not.toHaveProperty('lastReadMessageId')
    await db().update(conversationMembers).set({ lastReadMessageId: after }).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, a.id)))
    expect((await thread(c, id)).data.members.find((m) => m.userId === a.id)).toMatchObject({ lastReadMessageId: after })
  })
})

describe('a person who left sees the others as they were when they left', () => {
  it('avatars and members agree, and do not change when someone else leaves later', async () => {
    const id = await group('Project X', [
      { p: a, joinedAt: ago(6 * DAY), leftAt: ago(DAY) }, // leaves after b did
      { p: b, joinedAt: ago(5 * DAY), leftAt: ago(3 * DAY) },
      { p: c, joinedAt: ago(5 * DAY) },
    ])
    await put(id, c, ago(4 * DAY))
    const row = (await list(b)).data.items[0]!
    expect(row.avatars.map((u) => u.id)).toEqual([a.id, c.id])
    const t = (await thread(b, id)).data
    expect(t.avatars.map((u) => u.id)).toEqual([a.id, c.id])
    expect(t.members.map((m) => [m.userId, m.active])).toEqual([[a.id, true], [c.id, true], [b.id, false]])
  })
})

describe('PUT read under a race', () => {
  it('two concurrent reads never move the mark back', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const m1 = await put(id, b, ago(5000))
    const m2 = await put(id, b, ago(4000))
    const stored = async () => (await db().select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, a.id))))[0]!.lastReadMessageId
    for (const order of [[m1, m2], [m2, m1]] as const) {
      await db().update(conversationMembers).set({ lastReadMessageId: null }).where(eq(conversationMembers.userId, a.id))
      rec.calls.length = 0
      rec.events.length = 0
      const res = await Promise.all(order.map((messageId) => as(a)('PUT', CHAT_ROUTES.read(id), { messageId })))
      expect(res.map((r) => r.status)).toEqual([204, 204])
      expect(await stored()).toBe(m2)
      const marks = rec.events.filter((e) => e.t === 'read').map((e) => (e as { messageId: string }).messageId)
      expect(marks.at(-1)).toBe(m2)
      expect([...marks].sort()).toEqual(marks) // events never go backward
    }
  })
})

describe('a clientId written by someone else between the lookup and the insert', () => {
  /** A `Db` whose transactions write the winner's row (on the real connection) just before the first message insert. */
  function racing(winnerFor: (input: { conversationId: string; authorId: string; clientId: string }) => Promise<void>) {
    const real = db()
    let fired = false
    return new Proxy(real, {
      get(target, prop, receiver) {
        if (prop !== 'transaction') return Reflect.get(target, prop, receiver)
        return (fn: (tx: unknown) => Promise<unknown>, cfg?: unknown) =>
          target.transaction(
            (tx) =>
              fn(
                new Proxy(tx, {
                  get(t, p, r) {
                    if (p !== 'insert') return Reflect.get(t, p, r)
                    return (table: unknown) => {
                      const builder = t.insert(table as typeof messages)
                      if (table !== messages || fired) return builder
                      return {
                        values: (v: { conversationId: string; authorId: string; clientId: string }) => ({
                          returning: async () => {
                            fired = true
                            await winnerFor(v)
                            return builder.values(v as never).returning()
                          },
                        }),
                      }
                    }
                  },
                }),
              ),
            cfg as never,
          )
      },
    })
  }

  it('answers with the stored message, publishes nothing and stores one row', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const clientId = newId()
    const winnerId = newId()
    const server = createChatServer(
      racing(async (v) => {
        await db().insert(messages).values({ id: winnerId, conversationId: v.conversationId, authorId: v.authorId, clientId: v.clientId, body: 'winner', createdAt: new Date() })
      }),
      { hub: () => rec },
    )
    const res = await server.send(asUser(a), id, { clientId, body: 'loser' })
    expect(res).toMatchObject({ id: winnerId, body: 'winner' })
    expect(await rowsOf(id)).toHaveLength(1)
    expect(rec.calls).toEqual([])
  })

  it('a winner in another conversation is invalid_input', async () => {
    const id = await group('Project X', [{ p: a }, { p: b }])
    const other = await group('Other', [{ p: a }, { p: c }])
    const server = createChatServer(
      racing(async (v) => {
        await db().insert(messages).values({ id: newId(), conversationId: other, authorId: v.authorId, clientId: v.clientId, body: 'elsewhere', createdAt: new Date() })
      }),
      { hub: () => rec },
    )
    await expect(server.send(asUser(a), id, { clientId: newId(), body: 'loser' })).rejects.toMatchObject({ code: 'invalid' })
    expect(await rowsOf(id)).toHaveLength(0)
  })
})
