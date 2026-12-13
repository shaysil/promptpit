// What deleting people does to their conversations (PLAN RC.7): `unseed` (the demo reset and `npm run db:unseed`) deletes the
// seed people, and their seats cascade away. A conversation nobody is in any more is deleted with what points at it without a
// foreign key; a group with no active owner goes to `nextOwner`; the demo reset also closes the sockets of the people it deletes.
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { newId } from '../../../shared/domain/ids.ts'
import { WS_CLOSE } from '../../../shared/rules/realtime.ts'
import { unseed } from '../../_db/unseed.ts'
import { conversationMembers, conversations, media, mentions, messageImages, messages, notifications, user } from '../../_db/schema.ts'
import { SEED_USERS, seed } from '../../_db/seed/index.ts'
import { recordingPublisher } from '../../_realtime/publisher.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { makeUser } from '../../_test/factories.ts'
import { createTestApp } from '../../_test/request.ts'
import { createDemoServer } from './demo.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
beforeAll(async () => {
  handle = await createTestDb()
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await resetTestDb(handle)
})

const NOW = new Date('2026-12-07T12:00:00.000Z')
const DAY = 86_400_000
const db = () => handle.db
const [S1, S2] = [SEED_USERS[0]!.id, SEED_USERS[1]!.id]

interface Seat {
  userId: string
  joinedAt: Date
  role?: 'owner' | 'member'
  leftAt?: Date | null
}
async function group(name: string, seats: Seat[]): Promise<string> {
  const id = newId()
  await db().insert(conversations).values({ id, kind: 'group', name, createdBy: seats[0]!.userId, createdAt: new Date(NOW.getTime() - 9 * DAY) })
  await db()
    .insert(conversationMembers)
    .values(seats.map((s, i) => ({ id: newId(), conversationId: id, userId: s.userId, role: s.role ?? (i === 0 ? 'owner' : 'member'), joinedAt: s.joinedAt, leftAt: s.leftAt ?? null })))
  return id
}
const ago = (n: number) => new Date(NOW.getTime() - n * DAY)
const roleOf = async (id: string, userId: string) =>
  (await db().select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, userId))))[0]?.role

describe('unseed and conversations', () => {
  it('a group whose seed owner is deleted goes to the member who joined earliest; the rest is untouched', async () => {
    await seed(db(), NOW)
    const r1 = await makeUser(db())
    const r2 = await makeUser(db())
    const r3 = await makeUser(db())
    const id = await group('Mixed', [
      { userId: S1, joinedAt: ago(8) },
      { userId: r2.id, joinedAt: ago(5) },
      { userId: r1.id, joinedAt: ago(6) },
      { userId: r3.id, joinedAt: ago(4) },
    ])
    await unseed(db())
    expect(await roleOf(id, r1.id)).toBe('owner')
    expect(await roleOf(id, r2.id)).toBe('member')
    expect(await roleOf(id, r3.id)).toBe('member')
    expect(await db().select().from(conversationMembers).where(eq(conversationMembers.conversationId, id))).toHaveLength(3)
  })

  it('a group that has an owner still is not changed', async () => {
    await seed(db(), NOW)
    const r1 = await makeUser(db())
    const r2 = await makeUser(db())
    const id = await group('Owned', [
      { userId: r2.id, joinedAt: ago(5) },
      { userId: S1, joinedAt: ago(8) },
      { userId: r1.id, joinedAt: ago(6) },
    ])
    await unseed(db())
    expect(await roleOf(id, r2.id)).toBe('owner')
    expect(await roleOf(id, r1.id)).toBe('member')
  })

  it('a group of seed people only is deleted with its messages, mention rows, image rows and alerts; former members do not keep it alive', async () => {
    await seed(db(), NOW)
    const real = await makeUser(db())
    const id = await group('Seeds', [
      { userId: S1, joinedAt: ago(8) },
      { userId: S2, joinedAt: ago(7) },
      { userId: real.id, joinedAt: ago(8), leftAt: ago(6) }, // left long ago: nobody active remains
    ])
    const m = newId()
    await db().insert(messages).values({ id: m, conversationId: id, authorId: S1, clientId: m, body: 'hi', createdAt: ago(7) })
    const mediaId = newId()
    await db().insert(media).values({ id: mediaId, ownerId: real.id, kind: 'message', mime: 'image/webp', width: 4, height: 4, bytes: 10, status: 'ready', attachedAt: NOW })
    await db().insert(messageImages).values({ messageId: m, mediaId, position: 0 })
    await db().insert(mentions).values({ sourceType: 'message', sourceId: m, userId: real.id })
    await db().insert(notifications).values({ id: newId(), recipientId: real.id, type: 'mention', actorIds: [S1], conversationId: id, messageId: m })

    await unseed(db())
    expect(await db().select().from(conversations).where(eq(conversations.id, id))).toHaveLength(0)
    expect(await db().select().from(messages).where(eq(messages.id, m))).toHaveLength(0)
    expect(await db().select().from(media).where(eq(media.id, mediaId))).toHaveLength(0)
    expect(await db().select().from(mentions).where(eq(mentions.sourceId, m))).toHaveLength(0)
    expect(await db().select().from(notifications).where(eq(notifications.conversationId, id))).toHaveLength(0)
  })

  it('a conversation with no seed person is not looked at', async () => {
    await seed(db(), NOW)
    const r1 = await makeUser(db())
    const r2 = await makeUser(db())
    const id = await group('Real', [{ userId: r1.id, joinedAt: ago(5) }, { userId: r2.id, joinedAt: ago(5) }])
    await unseed(db())
    expect(await roleOf(id, r1.id)).toBe('owner')
    expect(await db().select().from(conversations).where(eq(conversations.id, id))).toHaveLength(1)
  })
})

describe('the demo reset', () => {
  it('closes the sockets of the people it deletes and makes the hub forget them, their friends and their conversations', async () => {
    await seed(db(), NOW)
    const app = createTestApp(db())
    const real = await makeUser(db())
    const id = await group('Mixed', [{ userId: real.id, joinedAt: ago(5) }, { userId: S1, joinedAt: ago(5) }])
    const hub = Object.assign(recordingPublisher(), { onlineFriends: async () => [] as string[], isMember: async () => true })
    const demo = createDemoServer(db(), { auth: app.auth, now: () => NOW, hub: () => hub })
    await demo.reset()
    const closed = hub.calls.filter((c) => c.op === 'closeUser')
    expect(new Set(closed.map((c) => (c as { userId: string }).userId))).toEqual(new Set(SEED_USERS.map((u) => u.id)))
    for (const c of closed) expect((c as { code: number }).code).toBe(WS_CLOSE.sessionEnded)
    // the sockets close first; everything the hub cached is forgotten afterwards, once the new seed and welcome package are in
    const lastClose = hub.calls.map((c) => c.op).lastIndexOf('closeUser')
    const firstInvalidate = hub.calls.findIndex((c) => c.op.startsWith('invalidate'))
    expect(lastClose).toBeLessThan(firstInvalidate)
    expect(hub.calls).toContainEqual({ op: 'invalidateConversation', conversationId: id })
    const forgotten = new Set(hub.calls.filter((c) => c.op === 'invalidateUser').map((c) => (c as { userId: string }).userId))
    for (const u of SEED_USERS) expect(forgotten.has(u.id)).toBe(true)
    expect(forgotten.has(real.id)).toBe(true) // the welcome package gave the local account new friends
    // the real person lost nothing but the seat of the seed person
    expect(await db().select().from(user).where(eq(user.id, real.id))).toHaveLength(1)
  })

  it('works with no hub', async () => {
    await seed(db(), NOW)
    const app = createTestApp(db())
    await expect(createDemoServer(db(), { auth: app.auth, now: () => NOW }).reset()).resolves.toBeGreaterThan(0)
  })
})
