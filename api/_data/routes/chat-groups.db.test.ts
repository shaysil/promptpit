// Groups, mute and the online setting (PLAN RC.7, RC-spec §5, §6): real Better Auth, real sessions, the test database. The
// events go to a recording publisher, except in "with a real hub", which runs the real hub with fake sockets.
import { and, eq, isNull, sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES, type ConversationWire, type DirectSendResultWire, type MessagePageWire, type MessageWire } from '../../../shared/chat-api.ts'
import { DATA_ROUTES } from '../../../shared/data-api.ts'
import { newId } from '../../../shared/domain/ids.ts'
import type { User } from '../../../shared/domain/types.ts'
import { serverEventSchema, type ServerEvent } from '../../../shared/realtime/events.ts'
import { mediaKey, thumbKey } from '../../../shared/rules/media.ts'
import {
  conversationMembers,
  conversations,
  friendRequests,
  friendships,
  media,
  mentions,
  messageImages,
  messages,
  notifications,
  profiles,
  user,
} from '../../_db/schema.ts'
import { createHub, type Hub, type HubLoaders, type SocketLike } from '../../_realtime/hub.ts'
import { recordingPublisher, type PublisherCall } from '../../_realtime/publisher.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { befriend, makeUser } from '../../_test/factories.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let admin: Person, a: Person, b: Person, c: Person, d: Person, e: Person
let as: (p: Person) => ReturnType<typeof client>

type TestHub = ReturnType<typeof recordingPublisher> & Pick<Hub, 'onlineFriends' | 'isMember'>
const makeRecorder = (): TestHub => Object.assign(recordingPublisher(), { onlineFriends: async () => [] as string[], isMember: async () => true })
let rec: TestHub
/** What the routes publish through: the recorder, a real hub or a throwing publisher, as a test chooses. */
let current: () => Pick<Hub, 'publish' | 'invalidateConversation' | 'invalidateUser' | 'closeUser' | 'closeSession' | 'onlineFriends' | 'isMember'> &
  Partial<Pick<Hub, 'isOnline'>>
/** When set, the routes' clock stands still there. */
let frozen: Date | undefined
/** When set, every reading of the routes' clock is later than the one before (one second apart). */
let stepper: (() => Date) | undefined

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db, { now: () => stepper?.() ?? frozen ?? new Date(), hub: () => current() })
  ;[admin, a, b, c, d, e] = (await signUpCast(app, ['Owner Admin', 'Ava Author', 'Ben Reader', 'Cy Reader', 'Dee Reader', 'Eve Reader'])) as [
    Person,
    Person,
    Person,
    Person,
    Person,
    Person,
  ]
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
  await handle.db.update(profiles).set({ showOnline: true })
  rec = makeRecorder()
  current = () => rec
  frozen = undefined
  stepper = undefined
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

const db = () => handle.db
const DAY = 86_400_000
const ago = (ms: number) => new Date(Date.now() - ms)

/** A clock that moves only when a test says so: every write then has its own instant (no two share a millisecond). */
function clock(): () => Date {
  let t = Date.now()
  return () => {
    t += 10_000
    frozen = new Date(t)
    return frozen
  }
}

// --- Fixtures ----------------------------------------------------------------------------------------------------------------

interface Seat {
  p: { id: string }
  joinedAt?: Date
  leftAt?: Date | null
  role?: 'owner' | 'member'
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
        role: s.role ?? (i === 0 ? 'owner' : 'member'),
        joinedAt: s.joinedAt ?? createdAt,
        leftAt: s.leftAt ?? null,
        muted: s.muted ?? false,
      })),
    )
  return id
}
/** A message written straight into the table. */
async function put(conversationId: string, author: { id: string } | null, createdAt: Date, extra: Partial<typeof messages.$inferInsert> = {}): Promise<string> {
  const id = extra.id ?? newId()
  await db()
    .insert(messages)
    .values({ id, conversationId, authorId: author?.id ?? null, clientId: id, body: `m ${id.slice(-4)}`, createdAt, ...extra })
  await db().update(conversations).set({ lastMessageAt: createdAt }).where(eq(conversations.id, conversationId))
  return id
}
const fillers = async (n: number) => Promise.all(Array.from({ length: n }, () => makeUser(db())))

const create = (p: Person, name: string, memberIds: string[]) => as(p)<ConversationWire>('POST', CHAT_ROUTES.conversations(), { name, memberIds })
const rename = (p: Person, id: string, name: string) => as(p)<ConversationWire>('PATCH', CHAT_ROUTES.conversation(id), { name })
const addMember = (p: Person, id: string, userId: string) => as(p)<ConversationWire>('POST', CHAT_ROUTES.members(id), { userId })
const removeMember = (p: Person, id: string, userId: string) => as(p)('DELETE', CHAT_ROUTES.member(id, userId))
const mute = (p: Person, id: string, on: boolean) => as(p)(on ? 'PUT' : 'DELETE', CHAT_ROUTES.mute(id))
const send = (p: Person, conversationId: string, body: string) => as(p)<MessageWire>('POST', CHAT_ROUTES.messages(conversationId), { clientId: newId(), body })
const page = (p: Person, conversationId: string) => as(p)<MessagePageWire>('GET', CHAT_ROUTES.messages(conversationId))
const thread = (p: Person, conversationId: string) => as(p)<ConversationWire>('GET', CHAT_ROUTES.conversation(conversationId))
const unreadCount = async (p: Person) => (await as(p)<{ count: number }>('GET', CHAT_ROUTES.unread())).data.count
const listOf = (p: Person) => as(p)<{ items: { id: string; unread: number; muted: boolean }[] }>('GET', CHAT_ROUTES.conversations())
const kinds = async (p: Person, id: string) => (await page(p, id)).data.items.map((m) => m.system?.kind ?? m.body)
const openSeats = (id: string) => db().select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, id), isNull(conversationMembers.leftAt)))
const roleOf = async (id: string, p: { id: string }) =>
  (await openSeats(id)).find((r) => r.userId === p.id)?.role

/**
 * Makes the transaction that writes `table` fail AT COMMIT (a deferred constraint trigger raises), after every statement of the
 * request ran and the outbox was filled: the strongest rollback a test can ask for. Returns the cleanup.
 */
async function failAtCommit(table: string, on: 'insert' | 'update' | 'delete'): Promise<() => Promise<unknown>> {
  await db().execute(sql`create or replace function pp_inject_fail() returns trigger language plpgsql as $$ begin raise exception 'injected'; end $$`)
  await db().execute(sql.raw(`create constraint trigger pp_inject_fail_t after ${on} on ${table} deferrable initially deferred for each row execute function pp_inject_fail()`))
  return () => db().execute(sql.raw(`drop trigger pp_inject_fail_t on ${table}`))
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Holds the conversation row locked in another transaction until `release()`; `done` resolves once it committed. */
async function holdConversation(id: string, whileHeld: (tx: Parameters<Parameters<Handle['db']['transaction']>[0]>[0]) => Promise<void>) {
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  let locked!: () => void
  const ready = new Promise<void>((r) => (locked = r))
  const done = db().transaction(async (tx) => {
    await tx.select().from(conversations).where(eq(conversations.id, id)).for('no key update')
    locked()
    await gate
    await whileHeld(tx)
  })
  await ready
  return { release, done }
}
/** Whether a promise has settled after `ms` (it must stay pending while a lock is held). */
async function pendingAfter(p: Promise<unknown>, ms = 400): Promise<boolean> {
  let settled = false
  void p.then(
    () => (settled = true),
    () => (settled = true),
  )
  await sleep(ms)
  return !settled
}

/** Every call to the publisher is in this order: all invalidations, then the events. */
function invalidationsBeforeEvents(calls: readonly PublisherCall[]): boolean {
  const firstPublish = calls.findIndex((c) => c.op === 'publish')
  const lastInvalidate = calls.map((c) => c.op.startsWith('invalidate')).lastIndexOf(true)
  return firstPublish === -1 || lastInvalidate < firstPublish
}
const eventsOf = <T extends ServerEvent['t']>(t: T) => rec.events.filter((x): x is Extract<ServerEvent, { t: T }> => x.t === t)

// --- Creating a group ----------------------------------------------------------------------------------------------------------

describe('POST conversations', () => {
  it('makes the creator the owner and writes the "created" line with the seats, in one transaction', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    const res = await create(a, '  Project X  ', [b.id, c.id])
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ kind: 'group', name: 'Project X', myRole: 'owner' })
    expect(res.data.members.map((m) => [m.userId, m.role, m.active]).sort()).toEqual(
      [[a.id, 'owner', true], [b.id, 'member', true], [c.id, 'member', true]].sort(),
    )
    const id = res.data.id
    const seats = await db().select().from(conversationMembers).where(eq(conversationMembers.conversationId, id))
    const [line] = await db().select().from(messages).where(eq(messages.conversationId, id))
    expect(line!.system).toEqual({ kind: 'created', actorId: a.id })
    expect(line!.authorId).toBeNull()
    for (const s of seats) expect(s.joinedAt.getTime()).toBe(line!.createdAt.getTime())
    // every member sees the line, and it shows as the newest message
    for (const p of [a, b, c]) expect(await kinds(p, id)).toEqual(['created'])
    expect((await listOf(b)).data.items.map((r) => r.id)).toEqual([id])
    // events: the cache first, then the conversation and the line, to the members
    expect(invalidationsBeforeEvents(rec.calls)).toBe(true)
    expect(rec.calls[0]).toEqual({ op: 'invalidateConversation', conversationId: id })
    expect(eventsOf('conversation.changed')).toEqual([{ t: 'conversation.changed', conversationId: id }])
    expect(eventsOf('message.new').map((m) => m.message.system?.kind)).toEqual(['created'])
    for (const ev of rec.events) expect(serverEventSchema.safeParse(ev).success).toBe(true)
  })

  it('one friend is invalid_input, and the group is not made', async () => {
    await befriend(db(), a.id, b.id)
    const res = await create(a, 'Pair', [b.id])
    expect(res.status).toBe(400)
    expect(res.error?.code).toBe('invalid_input')
    expect(await db().select().from(conversations)).toHaveLength(0)
    expect(rec.calls).toEqual([])
  })

  it('a name that is blank or longer than 60 is invalid_input', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    expect((await create(a, '   ', [b.id, c.id])).error?.code).toBe('invalid_input')
    expect((await create(a, 'x'.repeat(61), [b.id, c.id])).error?.code).toBe('invalid_input')
    expect((await create(a, 'x'.repeat(60), [b.id, c.id])).status).toBe(201)
  })

  it('a person who is not your friend is not_friends, and nothing is written', async () => {
    await befriend(db(), a.id, b.id)
    const res = await create(a, 'Project X', [b.id, c.id])
    expect(res.status).toBe(403)
    expect(res.error).toMatchObject({ code: 'forbidden', reason: 'not_friends' })
    expect(await db().select().from(conversations)).toHaveLength(0)
    // an id nobody has answers the same way
    expect((await create(a, 'Project X', [b.id, newId()])).error?.reason).toBe('not_friends')
  })

  it('yourself in the list, or the same person twice, is invalid_input', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    expect((await create(a, 'X', [a.id, b.id])).error?.code).toBe('invalid_input')
    expect((await create(a, 'X', [b.id, b.id])).error?.code).toBe('invalid_input')
  })

  it('a blocked friend is refused with the reason blocked', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    await db().update(user).set({ banned: true }).where(eq(user.id, c.id))
    const res = await create(a, 'X', [b.id, c.id])
    expect(res.status).toBe(403)
    expect(res.error?.reason).toBe('blocked')
  })

  it('the friends list leaves the blocked friend out, so a group of the listed friends is created; unblocking lists them again', async () => {
    for (const p of [b, c, d]) await befriend(db(), a.id, p.id)
    await db().update(user).set({ banned: true }).where(eq(user.id, c.id))
    const listed = (await as(a)<User[]>('GET', DATA_ROUTES.userFriends(a.id))).data.map((u) => u.id)
    expect(listed).toEqual([b.id, d.id])
    const made = await create(a, 'Without Cy', listed)
    expect(made.status).toBe(201)
    expect(made.data.members.map((m) => m.userId).sort()).toEqual([a.id, b.id, d.id].sort())
    await db().update(user).set({ banned: false }).where(eq(user.id, c.id))
    expect((await as(a)<User[]>('GET', DATA_ROUTES.userFriends(a.id))).data.map((u) => u.id)).toEqual([b.id, c.id, d.id])
  })

  it('19 friends make a group of 20; 20 friends are invalid_input', async () => {
    const people = await fillers(20)
    for (const p of people) await befriend(db(), a.id, p.id)
    expect((await create(a, 'Twenty', people.slice(0, 20).map((p) => p.id))).status).toBe(400)
    const ok = await create(a, 'Twenty', people.slice(0, 19).map((p) => p.id))
    expect(ok.status).toBe(201)
    expect(ok.data.members).toHaveLength(20)
  })

  it('an admin is an ordinary person: not a member, nothing visible', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    const { data } = await create(a, 'Project X', [b.id, c.id])
    expect((await thread(admin, data.id)).status).toBe(404)
    expect((await rename(admin, data.id, 'mine')).status).toBe(404)
    expect((await addMember(admin, data.id, d.id)).status).toBe(404)
    expect((await removeMember(admin, data.id, b.id)).status).toBe(404)
    expect((await mute(admin, data.id, true)).status).toBe(404)
  })
})

// --- Renaming ------------------------------------------------------------------------------------------------------------------------

describe('PATCH conversations/:id', () => {
  it('the owner renames; every member sees the "renamed" line with the new name', async () => {
    const id = await group('Old', [{ p: a }, { p: b }, { p: c }])
    const res = await rename(a, id, '  New name ')
    expect(res.status).toBe(200)
    expect(res.data.name).toBe('New name')
    const [line] = (await page(c, id)).data.items
    expect(line!.system).toEqual({ kind: 'renamed', actorId: a.id, name: 'New name' })
    expect((await thread(b, id)).data.name).toBe('New name')
    expect(invalidationsBeforeEvents(rec.calls)).toBe(true)
    expect(eventsOf('conversation.changed')).toHaveLength(1)
    expect(eventsOf('message.new')).toHaveLength(1)
  })

  it('a member who is not the owner is forbidden', async () => {
    const id = await group('Old', [{ p: a }, { p: b }])
    const res = await rename(b, id, 'Mine')
    expect(res.status).toBe(403)
    expect(res.error?.code).toBe('forbidden')
    expect((await thread(a, id)).data.name).toBe('Old')
    expect(rec.events).toEqual([])
  })

  it('the same name changes nothing: no line, no event', async () => {
    const id = await group('Same', [{ p: a }, { p: b }])
    const res = await rename(a, id, 'Same')
    expect(res.status).toBe(200)
    expect(await db().select().from(messages)).toHaveLength(0)
    expect(rec.calls).toEqual([])
  })

  it('a stranger gets not_found, a former member gets not_member, a direct conversation is invalid', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c, leftAt: ago(1000) }])
    expect((await rename(d, id, 'x')).status).toBe(404)
    const former = await rename(c, id, 'x')
    expect(former.status).toBe(403)
    expect(former.error?.reason).toBe('not_member')
    await befriend(db(), a.id, b.id)
    const direct = await as(a)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: b.id, clientId: newId(), body: 'hi' })
    expect((await rename(a, direct.data.conversationId, 'x')).error?.code).toBe('invalid_input')
  })
})

// --- Adding ------------------------------------------------------------------------------------------------------------------------------

describe('POST conversations/:id/members', () => {
  it('a member adds their own friend: the "added" line is visible to the added person, older messages are not', async () => {
    const id = await group('G', [{ p: a }, { p: b }])
    await put(id, a, ago(5000), { body: 'before you came' })
    await befriend(db(), b.id, c.id) // b's friend, not the owner's
    const res = await addMember(b, id, c.id)
    expect(res.status).toBe(200)
    expect(res.data.members.find((m) => m.userId === c.id)).toMatchObject({ role: 'member', active: true })
    const seen = await page(c, id)
    expect(seen.data.items.map((m) => m.system?.kind ?? m.body)).toEqual(['added'])
    expect(seen.data.items[0]!.system).toEqual({ kind: 'added', actorId: b.id, targetIds: [c.id] })
    expect((await page(a, id)).data.items.map((m) => m.system?.kind ?? m.body)).toEqual(['before you came', 'added'])
    const [seat] = (await openSeats(id)).filter((r) => r.userId === c.id)
    const [line] = await db().select().from(messages).where(and(eq(messages.conversationId, id), eq(messages.id, seen.data.items[0]!.id)))
    expect(seat!.joinedAt.getTime()).toBe(line!.createdAt.getTime())
    expect(invalidationsBeforeEvents(rec.calls)).toBe(true)
    expect(rec.calls[0]).toEqual({ op: 'invalidateConversation', conversationId: id })
  })

  it('a person who is not the adder\'s friend is not_friends, even when they are the owner\'s friend', async () => {
    const id = await group('G', [{ p: a }, { p: b }])
    await befriend(db(), a.id, c.id)
    const res = await addMember(b, id, c.id)
    expect(res.status).toBe(403)
    expect(res.error?.reason).toBe('not_friends')
    expect((await addMember(b, id, newId())).error?.reason).toBe('not_friends')
    expect(await openSeats(id)).toHaveLength(2)
  })

  it('a person who is already in is 409 already_member', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    await befriend(db(), a.id, c.id)
    const res = await addMember(a, id, c.id)
    expect(res.status).toBe(409)
    expect(res.error?.reason).toBe('already_member')
  })

  it('a blocked friend is refused with the reason blocked', async () => {
    const id = await group('G', [{ p: a }, { p: b }])
    await befriend(db(), a.id, c.id)
    await db().update(user).set({ banned: true }).where(eq(user.id, c.id))
    const res = await addMember(a, id, c.id)
    expect(res.status).toBe(403)
    expect(res.error?.reason).toBe('blocked')
  })

  it('the 21st is 409 group_full; a blocked member does not count', async () => {
    const people = await fillers(19)
    const id = await group('Full', [{ p: a }, ...people.map((p) => ({ p }))])
    expect(await openSeats(id)).toHaveLength(20)
    await befriend(db(), a.id, b.id)
    const full = await addMember(a, id, b.id)
    expect(full.status).toBe(409)
    expect(full.error?.reason).toBe('group_full')
    // one of the 19 is blocked: 19 count, so one more fits
    await db().update(user).set({ banned: true }).where(eq(user.id, people[0]!.id))
    const ok = await addMember(a, id, b.id)
    expect(ok.status).toBe(200)
    expect(ok.data.members.find((m) => m.userId === people[0]!.id)?.blocked).toBe(true)
    // now 19 counted + b = 20 counted: the next is full again
    await befriend(db(), a.id, c.id)
    expect((await addMember(a, id, c.id)).error?.reason).toBe('group_full')
  })

  it('two adds racing for the last seat: one wins, one is group_full', async () => {
    const people = await fillers(18)
    const id = await group('Full', [{ p: a }, { p: b }, ...people.map((p) => ({ p }))])
    expect(await openSeats(id)).toHaveLength(20 - 0)
    // 20 seats now; remove two to leave exactly one free seat (19 counted)
    await db().update(conversationMembers).set({ leftAt: new Date() }).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, people[0]!.id)))
    await befriend(db(), a.id, c.id)
    await befriend(db(), b.id, d.id)
    const [r1, r2] = await Promise.all([addMember(a, id, c.id), addMember(b, id, d.id)])
    expect([r1.status, r2.status].sort()).toEqual([200, 409])
    expect(await openSeats(id)).toHaveLength(20)
  })

  it('a former member cannot add (not_member), a stranger gets not_found, a direct conversation is invalid', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c, leftAt: ago(1000) }])
    await befriend(db(), c.id, d.id)
    await befriend(db(), e.id, d.id)
    expect((await addMember(c, id, d.id)).error?.reason).toBe('not_member')
    expect((await addMember(e, id, d.id)).status).toBe(404)
    await befriend(db(), a.id, b.id)
    const direct = await as(a)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: b.id, clientId: newId(), body: 'hi' })
    await befriend(db(), a.id, d.id)
    expect((await addMember(a, direct.data.conversationId, d.id)).error?.code).toBe('invalid_input')
  })

  it('a person added back gets a new row, and the old row stays', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c, leftAt: ago(DAY / 2), joinedAt: ago(DAY) }])
    await befriend(db(), a.id, c.id)
    expect((await addMember(a, id, c.id)).status).toBe(200)
    const rows = (await db().select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, c.id))))
    expect(rows).toHaveLength(2)
    expect(rows.filter((r) => r.leftAt === null)).toHaveLength(1)
  })
})

// --- Removing and leaving ----------------------------------------------------------------------------------------------------

describe('DELETE conversations/:id/members/:userId', () => {
  it('the owner removes a member: the "removed" line is visible to the others and not to the removed person', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    const tick = clock()
    tick()
    await send(b, id, 'while in')
    tick()
    const res = await removeMember(a, id, b.id)
    expect(res.status).toBe(204)
    tick()
    await send(c, id, 'after')
    expect(await kinds(b, id)).toEqual(['while in'])
    expect(await kinds(c, id)).toEqual(['while in', 'removed', 'after'])
    const row = (await db().select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, b.id))))[0]!
    const line = (await db().select().from(messages).where(eq(messages.conversationId, id))).find((m) => m.system?.kind === 'removed')!
    expect(row.leftAt!.getTime()).toBe(line.createdAt.getTime())
    expect(line.system).toEqual({ kind: 'removed', actorId: a.id, targetIds: [b.id] })
    // read-only for the removed person
    const view = await thread(b, id)
    expect(view.data.readOnly).toBe('left')
    const sent = await send(b, id, 'still here?')
    expect(sent.error?.reason).toBe('not_member')
  })

  it('the removed person and the one who leaves are told by name after the invalidation; the others get the usual events', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    await removeMember(a, id, b.id)
    const named = (userId: string) => ({ op: 'publish', event: { t: 'conversation.changed', conversationId: id }, recipientId: userId })
    expect(rec.calls[0]).toEqual({ op: 'invalidateConversation', conversationId: id })
    expect(rec.calls).toContainEqual(named(b.id))
    expect(rec.calls.findIndex((x) => x.op === 'publish' && x.recipientId === b.id)).toBeGreaterThan(rec.calls.findIndex((x) => x.op === 'publish' && x.recipientId === undefined))
    rec.calls.length = 0
    await removeMember(c, id, c.id)
    expect(rec.calls).toContainEqual(named(c.id))
    // the last person leaving: the conversation is gone, and the leaver's tabs still hear of it
    rec.calls.length = 0
    await removeMember(a, id, a.id)
    expect(rec.calls).toEqual([{ op: 'invalidateConversation', conversationId: id }, named(a.id)])
  })

  it('a member who is not the owner cannot remove anyone', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    const res = await removeMember(b, id, c.id)
    expect(res.status).toBe(403)
    expect(res.error?.code).toBe('forbidden')
    expect(await openSeats(id)).toHaveLength(3)
    expect(rec.events).toEqual([])
  })

  it('removing a person who is not in the group is not_found', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c, leftAt: ago(1000) }])
    expect((await removeMember(a, id, c.id)).status).toBe(404)
    expect((await removeMember(a, id, d.id)).status).toBe(404)
  })

  it('anyone leaves: the "left" line is visible to the others and not to the person who left', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    const tick = clock()
    tick()
    const res = await removeMember(c, id, c.id)
    expect(res.status).toBe(204)
    expect(await kinds(a, id)).toEqual(['left'])
    expect(await kinds(c, id)).toEqual([])
    expect((await thread(c, id)).data.readOnly).toBe('left')
    // leaving twice: no longer a member
    const again = await removeMember(c, id, c.id)
    expect(again.status).toBe(403)
    expect(again.error?.reason).toBe('not_member')
    expect(invalidationsBeforeEvents(rec.calls)).toBe(true)
  })

  it('the owner leaves: the member who joined earliest becomes the owner', async () => {
    const id = await group('G', [
      { p: a, joinedAt: ago(5 * DAY) },
      { p: c, joinedAt: ago(2 * DAY) },
      { p: b, joinedAt: ago(4 * DAY) },
      { p: d, joinedAt: ago(3 * DAY) },
    ])
    expect((await removeMember(a, id, a.id)).status).toBe(204)
    expect(await roleOf(id, b)).toBe('owner')
    expect(await roleOf(id, c)).toBe('member')
    expect(await roleOf(id, d)).toBe('member')
    expect((await thread(b, id)).data.myRole).toBe('owner')
    // the new owner may rename
    expect((await rename(b, id, 'Mine')).status).toBe(200)
    // and the old owner may not
    expect((await rename(a, id, 'Back')).error?.reason).toBe('not_member')
  })

  it('an owner who is removed by themself through the remove route is the same as leaving', async () => {
    const id = await group('G', [{ p: a, joinedAt: ago(5 * DAY) }, { p: b, joinedAt: ago(4 * DAY) }])
    expect((await removeMember(a, id, a.id)).status).toBe(204)
    expect(await roleOf(id, b)).toBe('owner')
    expect(await kinds(b, id)).toEqual(['left'])
  })

  it('a blocked member is the owner only when nobody else is active', async () => {
    const id = await group('G', [
      { p: a, joinedAt: ago(5 * DAY) },
      { p: b, joinedAt: ago(4 * DAY) },
      { p: c, joinedAt: ago(3 * DAY) },
    ])
    await db().update(user).set({ banned: true }).where(eq(user.id, b.id))
    await removeMember(a, id, a.id)
    expect(await roleOf(id, c)).toBe('owner')
    // c leaves: only the blocked b is left, and takes the group
    await removeMember(c, id, c.id)
    expect(await roleOf(id, b)).toBe('owner')
    expect(await db().select().from(conversations).where(eq(conversations.id, id))).toHaveLength(1)
  })

  it('the last member leaves: conversation, messages, media rows, objects, mentions and alerts are gone', async () => {
    const id = await group('G', [{ p: a }, { p: b, leftAt: ago(1000) }])
    const m = await put(id, a, ago(5000), { body: 'with a picture' })
    const mediaId = newId()
    await db().insert(media).values({ id: mediaId, ownerId: a.id, kind: 'message', mime: 'image/webp', width: 40, height: 30, bytes: 100, status: 'ready', attachedAt: new Date() })
    await db().insert(messageImages).values({ messageId: m, mediaId, position: 0 })
    await app.blobs.put(mediaKey(mediaId), new Uint8Array([1, 2, 3]), 'image/webp', 'attached')
    await app.blobs.put(thumbKey(mediaId), new Uint8Array([1]), 'image/webp', 'attached')
    await db().insert(mentions).values({ sourceType: 'message', sourceId: m, userId: b.id })
    await db().insert(notifications).values({ id: newId(), recipientId: b.id, type: 'mention', actorIds: [a.id], conversationId: id, messageId: m })
    // a mention row of an unrelated message survives
    const otherId = newId()
    await db().insert(mentions).values({ sourceType: 'message', sourceId: otherId, userId: b.id })

    const res = await removeMember(a, id, a.id)
    expect(res.status).toBe(204)
    expect(await db().select().from(conversations).where(eq(conversations.id, id))).toHaveLength(0)
    expect(await db().select().from(messages).where(eq(messages.conversationId, id))).toHaveLength(0)
    expect(await db().select().from(conversationMembers).where(eq(conversationMembers.conversationId, id))).toHaveLength(0)
    expect(await db().select().from(media).where(eq(media.id, mediaId))).toHaveLength(0)
    expect(await db().select().from(messageImages)).toHaveLength(0)
    expect(await db().select().from(mentions).where(and(eq(mentions.sourceType, 'message'), eq(mentions.sourceId, m)))).toHaveLength(0)
    expect(await db().select().from(notifications).where(eq(notifications.conversationId, id))).toHaveLength(0)
    expect(await db().select().from(mentions).where(eq(mentions.sourceId, otherId))).toHaveLength(1)
    expect(app.blobs.keys().filter((k) => k.includes(mediaId))).toEqual([])
    expect(rec.calls).toContainEqual({ op: 'invalidateConversation', conversationId: id })
    expect(eventsOf('message.new')).toEqual([])
  })

  it('a failing object delete is logged and the leave still succeeds', async () => {
    const id = await group('G', [{ p: a }])
    const m = await put(id, a, ago(5000))
    const mediaId = newId()
    await db().insert(media).values({ id: mediaId, ownerId: a.id, kind: 'message', mime: 'image/webp', width: 40, height: 30, bytes: 100, status: 'ready', attachedAt: new Date() })
    await db().insert(messageImages).values({ messageId: m, mediaId, position: 0 })
    vi.spyOn(app.blobs, 'delete').mockRejectedValueOnce(new Error('boom'))
    const res = await removeMember(a, id, a.id)
    expect(res.status).toBe(204)
    expect(await db().select().from(conversations).where(eq(conversations.id, id))).toHaveLength(0)
    expect(console.error).toHaveBeenCalled()
  })

  it('a leave that fails at commit publishes nothing and changes nothing', async () => {
    const id = await group('G', [{ p: a }, { p: b }])
    const undo = await failAtCommit('conversation_members', 'update')
    try {
      const res = await removeMember(a, id, b.id)
      expect(res.status).toBe(500)
    } finally {
      await undo()
    }
    expect(rec.calls).toEqual([])
    expect(await openSeats(id)).toHaveLength(2)
    expect(await db().select().from(messages).where(eq(messages.conversationId, id))).toHaveLength(0)
  })

  it('adding a member that fails at commit publishes nothing and leaves no seat or line', async () => {
    const id = await group('G', [{ p: a }, { p: b }])
    await befriend(db(), a.id, c.id)
    const undo = await failAtCommit('messages', 'insert')
    try {
      expect((await addMember(a, id, c.id)).status).toBe(500)
    } finally {
      await undo()
    }
    expect(rec.calls).toEqual([])
    expect(await openSeats(id)).toHaveLength(2)
  })
})

describe('leaving and coming back', () => {
  it('returns both periods and never the gap', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    const tick = clock()
    tick()
    const { data } = await create(a, 'Loop', [b.id, c.id])
    const id = data.id
    tick()
    await send(b, id, 'first period')
    tick()
    await removeMember(b, id, b.id)
    tick()
    await send(a, id, 'the gap')
    tick()
    expect((await addMember(a, id, b.id)).status).toBe(200)
    tick()
    await send(c, id, 'second period')
    expect(await kinds(b, id)).toEqual(['created', 'first period', 'added', 'second period'])
    expect(await kinds(a, id)).toEqual(['created', 'first period', 'left', 'the gap', 'added', 'second period'])
    // after the second leave, the same, read-only
    tick()
    await removeMember(b, id, b.id)
    tick()
    await send(a, id, 'gap two')
    expect(await kinds(b, id)).toEqual(['created', 'first period', 'added', 'second period'])
    expect((await thread(b, id)).data.readOnly).toBe('left')
    // the list shows one row for the conversation
    expect((await listOf(b)).data.items.filter((r) => r.id === id)).toHaveLength(1)
  })

  it('what was read in the first period stays read after coming back', async () => {
    const id = await group('G', [{ p: a }, { p: b }])
    const tick = clock()
    tick()
    const m = await send(a, id, 'one')
    await as(b)('PUT', CHAT_ROUTES.read(id), { messageId: m.data.id })
    expect(await unreadCount(b)).toBe(0)
    tick()
    await removeMember(b, id, b.id)
    tick()
    await befriend(db(), a.id, b.id)
    await addMember(a, id, b.id)
    expect(await unreadCount(b)).toBe(0)
  })
})

// --- Mute ----------------------------------------------------------------------------------------------------------------------------

describe('PUT and DELETE conversations/:id/mute', () => {
  it('a muted conversation is not in the badge count, and stays unread in the list', async () => {
    const one = await group('One', [{ p: a }, { p: b }])
    const two = await group('Two', [{ p: a }, { p: b }])
    await put(one, a, ago(2000))
    await put(two, a, ago(1000))
    expect(await unreadCount(b)).toBe(2)
    const res = await mute(b, one, true)
    expect(res.status).toBe(204)
    expect(await unreadCount(b)).toBe(1)
    const rows = (await listOf(b)).data.items
    expect(rows.find((r) => r.id === one)).toMatchObject({ unread: 1, muted: true })
    expect(rows.find((r) => r.id === two)).toMatchObject({ unread: 1, muted: false })
    // unmuting counts it again
    expect((await mute(b, one, false)).status).toBe(204)
    expect(await unreadCount(b)).toBe(2)
  })

  it('muting is your own: the other member is not muted', async () => {
    const id = await group('G', [{ p: a }, { p: b }])
    await put(id, b, ago(1000))
    await mute(b, id, true)
    expect(await unreadCount(a)).toBe(1)
    expect((await thread(a, id)).data.muted).toBe(false)
    expect((await thread(b, id)).data.muted).toBe(true)
  })

  it('muting twice is fine and publishes once', async () => {
    const id = await group('G', [{ p: a }, { p: b }])
    await mute(b, id, true)
    await mute(b, id, true)
    expect(eventsOf('conversation.changed')).toHaveLength(1)
    await mute(b, id, false)
    await mute(b, id, false)
    expect(eventsOf('conversation.changed')).toHaveLength(2)
  })

  it('tells only the caller\'s own tabs, by name', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    await mute(b, id, true)
    expect(rec.calls).toEqual([{ op: 'publish', event: { t: 'conversation.changed', conversationId: id }, recipientId: b.id }])
  })

  it('works in a direct conversation too', async () => {
    await befriend(db(), a.id, b.id)
    const direct = await as(a)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: b.id, clientId: newId(), body: 'hi' })
    expect(await unreadCount(b)).toBe(1)
    expect((await mute(b, direct.data.conversationId, true)).status).toBe(204)
    expect(await unreadCount(b)).toBe(0)
  })

  it('a stranger gets not_found, a former member gets not_member', async () => {
    const id = await group('G', [{ p: a }, { p: b, leftAt: ago(1000) }])
    expect((await mute(c, id, true)).status).toBe(404)
    expect((await mute(admin, id, true)).status).toBe(404)
    const former = await mute(b, id, true)
    expect(former.status).toBe(403)
    expect(former.error?.reason).toBe('not_member')
  })
})

// --- The online setting ------------------------------------------------------------------------------------------------------

describe('GET and PUT prefs/privacy', () => {
  const get = (p: Person) => as(p)<{ showOnline: boolean }>('GET', CHAT_ROUTES.privacyPrefs())
  const put_ = (p: Person, body: unknown) => as(p)<{ showOnline: boolean }>('PUT', CHAT_ROUTES.privacyPrefs(), body)

  it('defaults to on, saves, and answers the saved value', async () => {
    expect((await get(a)).data).toEqual({ showOnline: true })
    expect((await put_(a, { showOnline: false })).data).toEqual({ showOnline: false })
    expect((await get(a)).data).toEqual({ showOnline: false })
    expect((await get(b)).data).toEqual({ showOnline: true })
    expect((await db().select().from(profiles).where(eq(profiles.userId, a.id)))[0]!.showOnline).toBe(false)
    expect((await put_(a, { showOnline: true })).data).toEqual({ showOnline: true })
  })

  it('refuses a body that is not exactly { showOnline: boolean }', async () => {
    expect((await put_(a, { showOnline: 'no' })).error?.code).toBe('invalid_input')
    expect((await put_(a, {})).error?.code).toBe('invalid_input')
    expect((await put_(a, { showOnline: true, extra: 1 })).error?.code).toBe('invalid_input')
  })

  it('needs a session and a same-origin write', async () => {
    expect((await client(app)<unknown>('GET', CHAT_ROUTES.privacyPrefs())).status).toBe(401)
    const bad = await client(app, a.cookie)<unknown>('PUT', CHAT_ROUTES.privacyPrefs(), { showOnline: false }, { origin: 'http://evil.example' })
    expect(bad.status).toBe(403)
  })

  it('a change invalidates the person before any event; no change publishes nothing', async () => {
    await befriend(db(), a.id, b.id)
    await as(b)('POST', CHAT_ROUTES.directMessages(), { userId: a.id, clientId: newId(), body: 'hi' })
    rec.calls.length = 0
    await put_(a, { showOnline: false })
    // "Offline" goes to each friend BY NAME and after the invalidation: afterwards the audience rule would reach nobody.
    const ops = rec.calls.map((x) => (x.op === 'publish' ? `publish:${x.event.t}` : x.op))
    expect(ops).toEqual(['invalidateUser', 'publish:conversation.changed', 'publish:presence'])
    expect(rec.calls[0]).toEqual({ op: 'invalidateUser', userId: a.id })
    expect(rec.calls[2]).toEqual({ op: 'publish', event: { t: 'presence', userId: a.id, online: false }, recipientId: b.id })
    rec.calls.length = 0
    await put_(a, { showOnline: true })
    expect(rec.calls.map((x) => x.op)).toEqual(['invalidateUser', 'publish'])
    rec.calls.length = 0
    await put_(a, { showOnline: true })
    expect(rec.calls).toEqual([])
  })
})

// --- Friends: the hub learns about a changed friend list -----------------------------------------------------------------------------

describe('unfriend and accept tell the hub', () => {
  it('unfriend invalidates both people before the conversation.changed of their direct conversation', async () => {
    await befriend(db(), a.id, b.id)
    const direct = await as(a)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: b.id, clientId: newId(), body: 'hi' })
    rec.calls.length = 0
    rec.events.length = 0
    const res = await as(a)('DELETE', `/api/data/friends/${b.id}`)
    expect(res.status).toBe(204)
    const ops = rec.calls.map((c) => (c.op === 'publish' ? `publish:${c.event.t}` : c.op === 'invalidateUser' ? `invalidateUser:${c.userId === a.id ? 'a' : 'b'}` : c.op))
    expect(ops.slice(0, 2).sort()).toEqual(['invalidateUser:a', 'invalidateUser:b'])
    expect(ops.slice(2)).toEqual(['publish:conversation.changed', 'publish:presence', 'publish:presence'])
    expect(eventsOf('conversation.changed')).toEqual([{ t: 'conversation.changed', conversationId: direct.data.conversationId }])
    // each person is told, by name, that the other is offline now
    const named = rec.calls.filter((x) => x.op === 'publish' && x.event.t === 'presence')
    expect(named).toEqual(
      expect.arrayContaining([
        { op: 'publish', event: { t: 'presence', userId: a.id, online: false }, recipientId: b.id },
        { op: 'publish', event: { t: 'presence', userId: b.id, online: false }, recipientId: a.id },
      ]),
    )
    // unfriending again changes nothing
    rec.calls.length = 0
    await as(a)('DELETE', `/api/data/friends/${b.id}`)
    expect(rec.calls).toEqual([])
  })

  it('unfriending people with no conversation still invalidates both', async () => {
    await befriend(db(), a.id, c.id)
    await as(c)('DELETE', `/api/data/friends/${a.id}`)
    expect(rec.calls.map((x) => x.op)).toEqual(['invalidateUser', 'invalidateUser', 'publish', 'publish'])
    expect(rec.events.map((x) => x.t)).toEqual(['presence', 'presence'])
  })

  it('accept invalidates both people before the conversation.changed of an existing direct conversation', async () => {
    await befriend(db(), a.id, b.id)
    const direct = await as(a)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: b.id, clientId: newId(), body: 'hi' })
    await as(a)('DELETE', `/api/data/friends/${b.id}`)
    const sent = await as(a)<{ id: string }>('POST', '/api/data/friends/requests', { toId: b.id })
    expect(sent.status).toBe(200)
    rec.calls.length = 0
    rec.events.length = 0
    const res = await as(b)('POST', `/api/data/friends/requests/${sent.data.id}/accept`)
    expect(res.status).toBe(204)
    expect(rec.calls.slice(0, 2).map((x) => x.op)).toEqual(['invalidateUser', 'invalidateUser'])
    expect(new Set(rec.calls.slice(0, 2).map((x) => (x as { userId: string }).userId))).toEqual(new Set([a.id, b.id]))
    expect(eventsOf('conversation.changed')).toEqual([{ t: 'conversation.changed', conversationId: direct.data.conversationId }])
    // accepting again changes nothing
    rec.calls.length = 0
    await as(b)('POST', `/api/data/friends/requests/${sent.data.id}/accept`)
    expect(rec.calls).toEqual([])
  })

  it('a crossing request that is accepted by sending also invalidates both', async () => {
    await as(a)('POST', '/api/data/friends/requests', { toId: b.id })
    rec.calls.length = 0
    const res = await as(b)('POST', '/api/data/friends/requests', { toId: a.id })
    expect(res.status).toBe(200)
    // The two invalidations come first; the first sender then hears of the new friend_accept alert (RC.10).
    expect(rec.calls.map((x) => x.op)).toEqual(['invalidateUser', 'invalidateUser', 'publish'])
    expect(rec.calls[2]).toEqual({ op: 'publish', event: { t: 'alert.changed', unread: 1 }, recipientId: a.id })
  })

  it('a send that only makes a pending request invalidates nothing (the person asked only gets their alert count, RC.10)', async () => {
    await as(a)('POST', '/api/data/friends/requests', { toId: b.id })
    expect(rec.calls).toEqual([{ op: 'publish', event: { t: 'alert.changed', unread: 1 }, recipientId: b.id }])
    expect(await db().select().from(friendRequests)).toHaveLength(1)
  })

  it('an unfriend that fails at commit publishes nothing', async () => {
    await befriend(db(), a.id, b.id)
    await as(a)('POST', CHAT_ROUTES.directMessages(), { userId: b.id, clientId: newId(), body: 'hi' })
    rec.calls.length = 0
    const undo = await failAtCommit('friendships', 'delete')
    try {
      expect((await as(a)('DELETE', `/api/data/friends/${b.id}`)).status).toBe(500)
    } finally {
      await undo()
    }
    expect(rec.calls).toEqual([])
    expect(await db().select().from(friendships)).toHaveLength(1)
  })
})

// --- With the real hub --------------------------------------------------------------------------------------------------------------

describe('with a real hub', () => {
  function fakeSocket(): SocketLike & { got(): ServerEvent[]; clear(): void } {
    const sent: string[] = []
    return { send: (s) => void sent.push(s), close: () => {}, got: () => sent.map((s) => JSON.parse(s) as ServerEvent), clear: () => void (sent.length = 0) }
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
  const connect = async (hub: Hub, people: Person[]) => {
    const sockets = new Map<string, ReturnType<typeof fakeSocket>>()
    for (const p of people) {
      const s = fakeSocket()
      sockets.set(p.id, s)
      hub.add(p.id, `s-${p.id}`, s, EXPIRES)
    }
    await hub.idle()
    for (const s of sockets.values()) s.clear()
    return sockets
  }
  const types = (s: { got(): ServerEvent[] }, t: ServerEvent['t']) => s.got().filter((x) => x.t === t)

  it('a removed member with an open socket gets neither the "removed" line nor what follows', async () => {
    const hub = createHub(loaders)
    current = () => hub
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    const socks = await connect(hub, [a, b, c, d])
    // warm the member cache, as a first message would
    await send(a, id, 'hello')
    await hub.idle()
    expect(types(socks.get(b.id)!, 'message.new')).toHaveLength(1)
    for (const s of socks.values()) s.clear()

    await removeMember(a, id, b.id)
    await hub.idle()
    await send(a, id, 'after')
    await hub.idle()
    const lines = (s: { got(): ServerEvent[] }) => s.got().filter((x): x is Extract<ServerEvent, { t: 'message.new' }> => x.t === 'message.new').map((x) => x.message.system?.kind ?? x.message.body)
    expect(lines(socks.get(a.id)!)).toEqual(['removed', 'after'])
    expect(lines(socks.get(c.id)!)).toEqual(['removed', 'after'])
    expect(lines(socks.get(b.id)!)).toEqual([])
    expect(types(socks.get(b.id)!, 'conversation.changed')).toHaveLength(1) // only that, so their other tabs refresh
    expect(types(socks.get(d.id)!, 'conversation.changed')).toHaveLength(0)
    expect(lines(socks.get(d.id)!)).toEqual([])
    hub.closeAll()
  })

  it('an added person gets the "added" line and what follows, not what came before', async () => {
    const hub = createHub(loaders)
    current = () => hub
    const id = await group('G', [{ p: a }, { p: b }])
    await befriend(db(), a.id, c.id)
    const socks = await connect(hub, [a, b, c])
    await send(a, id, 'before') // warms the cache: the member list without c
    await hub.idle()
    for (const s of socks.values()) s.clear()

    await addMember(a, id, c.id)
    await send(b, id, 'after')
    await hub.idle()
    const lines = (s: { got(): ServerEvent[] }) => s.got().filter((x): x is Extract<ServerEvent, { t: 'message.new' }> => x.t === 'message.new').map((x) => x.message.system?.kind ?? x.message.body)
    expect(lines(socks.get(c.id)!)).toEqual(['added', 'after'])
    expect(types(socks.get(c.id)!, 'conversation.changed')).toHaveLength(1)
    expect(lines(socks.get(a.id)!)).toEqual(['added', 'after'])
    hub.closeAll()
  })

  it('a person who leaves gets nothing after, and the others get the "left" line', async () => {
    const hub = createHub(loaders)
    current = () => hub
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    const socks = await connect(hub, [a, b, c])
    await send(a, id, 'warm')
    await hub.idle()
    for (const s of socks.values()) s.clear()
    await removeMember(c, id, c.id)
    await hub.idle()
    const lines = (s: { got(): ServerEvent[] }) => s.got().filter((x): x is Extract<ServerEvent, { t: 'message.new' }> => x.t === 'message.new').map((x) => x.message.system?.kind ?? x.message.body)
    expect(lines(socks.get(a.id)!)).toEqual(['left'])
    expect(lines(socks.get(b.id)!)).toEqual(['left'])
    expect(lines(socks.get(c.id)!)).toEqual([])
    hub.closeAll()
  })

  it('a new group reaches its members at once', async () => {
    const hub = createHub(loaders)
    current = () => hub
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    const socks = await connect(hub, [a, b, c, d])
    const { data } = await create(a, 'New', [b.id, c.id])
    await hub.idle()
    for (const p of [a, b, c]) {
      expect(types(socks.get(p.id)!, 'conversation.changed'), p.name).toEqual([{ t: 'conversation.changed', conversationId: data.id }])
      expect(types(socks.get(p.id)!, 'message.new'), p.name).toHaveLength(1)
    }
    expect(socks.get(d.id)!.got()).toEqual([])
    hub.closeAll()
  })

  it('showOnline=false hides both ways; on again shows both ways', async () => {
    const hub = createHub(loaders)
    current = () => hub
    await befriend(db(), a.id, b.id)
    await connect(hub, [a, b])
    const online = async (p: Person) => (await as(p)<{ online: string[] }>('GET', CHAT_ROUTES.presence())).data.online
    expect(await online(a)).toEqual([b.id])
    expect(await online(b)).toEqual([a.id])
    await as(a)('PUT', CHAT_ROUTES.privacyPrefs(), { showOnline: false })
    expect(await online(a)).toEqual([]) // I hide: I do not see them either
    expect(await online(b)).toEqual([]) // they do not see me
    await as(a)('PUT', CHAT_ROUTES.privacyPrefs(), { showOnline: true })
    expect(await online(a)).toEqual([b.id])
    expect(await online(b)).toEqual([a.id])
    hub.closeAll()
  })

  it('the conversation list shows the dot only while both show it', async () => {
    const hub = createHub(loaders)
    current = () => hub
    await befriend(db(), a.id, b.id)
    const direct = await as(a)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: b.id, clientId: newId(), body: 'hi' })
    await connect(hub, [a, b])
    const row = async (p: Person) => (await as(p)<{ items: { id: string; online?: boolean }[] }>('GET', CHAT_ROUTES.conversations())).data.items.find((r) => r.id === direct.data.conversationId)
    expect((await row(a))?.online).toBe(true)
    await as(b)('PUT', CHAT_ROUTES.privacyPrefs(), { showOnline: false })
    expect((await row(a))?.online).toBe(false)
    expect((await row(b))?.online).toBe(false)
    hub.closeAll()
  })

  it('turning it off tells the friends who see you online; turning it on tells them again', async () => {
    const hub = createHub(loaders)
    current = () => hub
    await befriend(db(), a.id, b.id)
    const socks = await connect(hub, [a, b])
    const presence = () => types(socks.get(b.id)!, 'presence')
    await as(a)('PUT', CHAT_ROUTES.privacyPrefs(), { showOnline: false })
    await hub.idle()
    expect(presence()).toEqual([{ t: 'presence', userId: a.id, online: false }])
    socks.get(b.id)!.clear()
    await as(a)('PUT', CHAT_ROUTES.privacyPrefs(), { showOnline: true })
    await hub.idle()
    expect(presence()).toEqual([{ t: 'presence', userId: a.id, online: true }])
    hub.closeAll()
  })

  it('turning it off still tells the friends when the hub cache is cold or an event is already queued (a named-person route)', async () => {
    const hub = createHub(loaders)
    current = () => hub
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    const socks = await connect(hub, [a, b, c])
    // cold: the hub knows nothing about a (friends, setting), as after any invalidation or a restart of the caches
    hub.invalidateUser(a.id)
    await as(a)('PUT', CHAT_ROUTES.privacyPrefs(), { showOnline: false })
    await hub.idle()
    for (const p of [b, c]) expect(types(socks.get(p.id)!, 'presence'), p.name).toEqual([{ t: 'presence', userId: a.id, online: false }])
    // queued: a slow loader holds the queue while the PUT runs
    await as(a)('PUT', CHAT_ROUTES.privacyPrefs(), { showOnline: true })
    await hub.idle()
    for (const s of socks.values()) s.clear()
    hub.publish({ t: 'conversation.changed', conversationId: newId() }) // a cold member list: this one waits for a load
    await as(a)('PUT', CHAT_ROUTES.privacyPrefs(), { showOnline: false })
    await hub.idle()
    for (const p of [b, c]) expect(types(socks.get(p.id)!, 'presence'), p.name).toEqual([{ t: 'presence', userId: a.id, online: false }])
    // a, who now hides, is not told anything about the others
    expect(types(socks.get(a.id)!, 'presence')).toEqual([])
    hub.closeAll()
  })

  it('unfriending tells each person that the other is offline, though the friend lists no longer join them', async () => {
    const hub = createHub(loaders)
    current = () => hub
    await befriend(db(), a.id, b.id)
    const socks = await connect(hub, [a, b])
    hub.invalidateUser(a.id)
    hub.invalidateUser(b.id)
    await as(a)('DELETE', `/api/data/friends/${b.id}`)
    await hub.idle()
    expect(types(socks.get(b.id)!, 'presence')).toEqual([{ t: 'presence', userId: a.id, online: false }])
    expect(types(socks.get(a.id)!, 'presence')).toEqual([{ t: 'presence', userId: b.id, online: false }])
    hub.closeAll()
  })

  it('becoming friends tells each online person to the other; unfriending makes the friend list shrink at once', async () => {
    const hub = createHub(loaders)
    current = () => hub
    const socks = await connect(hub, [a, b, c])
    // warm the caches of the friend lists, as the first presence did
    await befriend(db(), c.id, a.id)
    hub.invalidateUser(a.id)
    hub.invalidateUser(c.id)
    for (const s of socks.values()) s.clear()
    const sent = await as(a)<{ id: string }>('POST', '/api/data/friends/requests', { toId: b.id })
    await as(b)('POST', `/api/data/friends/requests/${sent.data.id}/accept`)
    await hub.idle()
    const sees = (p: Person) => types(socks.get(p.id)!, 'presence').map((x) => (x as { userId: string }).userId)
    expect(sees(a)).toContain(b.id)
    expect(sees(b)).toContain(a.id)
    const online = async (p: Person) => (await as(p)<{ online: string[] }>('GET', CHAT_ROUTES.presence())).data.online
    expect(new Set(await online(a))).toEqual(new Set([b.id, c.id]))
    await as(b)('DELETE', `/api/data/friends/${a.id}`)
    expect(await online(a)).toEqual([c.id])
    expect(await online(b)).toEqual([])
    hub.closeAll()
  })
})

// --- Ownerless groups (an owner's account is deleted) ----------------------------------------------------------------------------

describe('a send, an edit and a delete wait for a leave in progress (the conversation row is locked)', () => {
  it('a send blocked behind a leave is refused afterwards: nothing is stamped after left_at', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    const held = await holdConversation(id, async (tx) => {
      await tx.update(conversationMembers).set({ leftAt: new Date() }).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, c.id)))
    })
    const sending = send(c, id, 'racing')
    expect(await pendingAfter(sending)).toBe(true) // without the lock it would have been answered at once
    held.release()
    await held.done
    const res = await sending
    expect(res.status).toBe(403)
    expect(res.error?.reason).toBe('not_member')
    expect((await db().select().from(messages).where(eq(messages.authorId, c.id)))).toHaveLength(0)
  })

  it('an edit and a delete of the leaver\'s own message wait too, and are then refused', async () => {
    const id = await group('G', [{ p: a }, { p: b }, { p: c }])
    const m = await put(id, c, new Date(Date.now() - 1000), { body: 'mine' })
    const held = await holdConversation(id, async (tx) => {
      await tx.update(conversationMembers).set({ leftAt: new Date() }).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, c.id)))
    })
    const editing = as(c)<MessageWire>('PATCH', CHAT_ROUTES.message(m), { body: 'changed' })
    const deleting = as(c)('DELETE', CHAT_ROUTES.message(m))
    expect(await pendingAfter(Promise.all([editing, deleting]))).toBe(true)
    held.release()
    await held.done
    expect((await editing).error?.reason).toBe('not_member')
    expect((await deleting).error?.reason).toBe('not_member')
    const [row] = await db().select().from(messages).where(eq(messages.id, m))
    expect([row!.body, row!.deletedAt, row!.editedAt]).toEqual(['mine', null, null])
  })

  it('the first send of an existing direct conversation waits as well', async () => {
    await befriend(db(), a.id, b.id)
    const first = await as(a)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: b.id, clientId: newId(), body: 'one' })
    const held = await holdConversation(first.data.conversationId, async () => {})
    const again = as(a)<DirectSendResultWire>('POST', CHAT_ROUTES.directMessages(), { userId: b.id, clientId: newId(), body: 'two' })
    expect(await pendingAfter(again)).toBe(true)
    held.release()
    await held.done
    expect((await again).status).toBe(200)
  })

  it('send and leave started together, on a clock that moves at every reading: no message is stamped after left_at', async () => {
    let t = Date.now()
    stepper = () => new Date((t += 1000))
    for (let i = 0; i < 5; i++) {
      const id = await group(`G${i}`, [{ p: a }, { p: b }, { p: c }])
      await Promise.all([send(c, id, 'x'), removeMember(a, id, c.id)])
      const [seat] = await db().select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, c.id)))
      for (const m of await db().select().from(messages).where(and(eq(messages.conversationId, id), eq(messages.authorId, c.id)))) {
        expect(m.createdAt.getTime(), `round ${i}`).toBeLessThan(seat!.leftAt!.getTime())
      }
    }
  })
})

describe('a group whose owner account is gone', () => {
  it('is read with the earliest-joined member as the owner, who may then rename', async () => {
    const [owner] = await fillers(1)
    const id = await group('G', [
      { p: owner!, joinedAt: ago(5 * DAY) },
      { p: c, joinedAt: ago(3 * DAY) },
      { p: b, joinedAt: ago(4 * DAY) },
    ])
    await db().delete(user).where(eq(user.id, owner!.id)) // cascades the membership
    const view = await thread(c, id)
    expect(view.data.myRole).toBe('member')
    expect(view.data.members.find((m) => m.userId === b.id)?.role).toBe('owner')
    expect((await thread(b, id)).data.myRole).toBe('owner')
    expect((await rename(c, id, 'No')).status).toBe(403)
    expect((await rename(b, id, 'Yes')).status).toBe(200)
    expect((await removeMember(b, id, c.id)).status).toBe(204)
  })

  it('the next group write writes the owner down, so a block does not move the group again', async () => {
    const [owner] = await fillers(1)
    const id = await group('G', [{ p: owner!, joinedAt: ago(5 * DAY) }, { p: b, joinedAt: ago(4 * DAY) }, { p: c, joinedAt: ago(3 * DAY) }])
    await db().delete(user).where(eq(user.id, owner!.id))
    expect(await roleOf(id, b)).toBe('member') // a read derives it, and writes nothing
    await thread(c, id)
    expect(await roleOf(id, b)).toBe('member')
    await befriend(db(), c.id, d.id)
    expect((await addMember(c, id, d.id)).status).toBe(200) // any group write
    expect(await roleOf(id, b)).toBe('owner')
    await db().update(user).set({ banned: true }).where(eq(user.id, b.id))
    expect((await thread(c, id)).data.members.find((m) => m.userId === b.id)?.role).toBe('owner')
    expect(await roleOf(id, c)).toBe('member')
  })

  it('the last one of them leaving the ownerless group deletes it', async () => {
    const [owner] = await fillers(1)
    const id = await group('G', [{ p: owner!, joinedAt: ago(5 * DAY) }, { p: b }])
    await db().delete(user).where(eq(user.id, owner!.id))
    expect((await removeMember(b, id, b.id)).status).toBe(204)
    expect(await db().select().from(conversations).where(eq(conversations.id, id))).toHaveLength(0)
  })
})
