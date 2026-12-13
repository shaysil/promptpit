// The hub's database loaders and `liveHub` (PLAN RC.9). Real tables on a test database.
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { newId } from '../../shared/domain/ids.ts'
import { conversationMembers, conversations, profiles, user } from '../_db/schema.ts'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { befriend, makeUser } from '../_test/factories.ts'
import { getHub } from './hub.ts'
import { dbLoaders, liveHub } from './loaders.ts'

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

const loaders = () => dbLoaders(() => handle.db)

describe('dbLoaders', () => {
  it('members: only the active seats, each with the start of the current period as an ISO time', async () => {
    const [a, b, c] = [await makeUser(handle.db), await makeUser(handle.db), await makeUser(handle.db)]
    const id = newId()
    const joined = new Date('2026-12-01T10:00:00.123Z')
    await handle.db.insert(conversations).values({ id, kind: 'group', name: 'G', createdBy: a.id, createdAt: joined })
    await handle.db.insert(conversationMembers).values([
      { id: newId(), conversationId: id, userId: a.id, role: 'owner', joinedAt: joined },
      { id: newId(), conversationId: id, userId: b.id, role: 'member', joinedAt: new Date('2026-12-02T00:00:00.000Z') },
      { id: newId(), conversationId: id, userId: c.id, role: 'member', joinedAt: joined, leftAt: new Date('2026-12-03T00:00:00.000Z') },
    ])
    const rows = [...(await loaders().members(id))].sort((x, y) => x.joinedAt.localeCompare(y.joinedAt))
    expect(rows).toEqual([
      { userId: a.id, joinedAt: '2026-12-01T10:00:00.123Z' },
      { userId: b.id, joinedAt: '2026-12-02T00:00:00.000Z' },
    ])
    expect([...(await loaders().members('no-such-conversation'))]).toEqual([])
  })

  it('friends: the other person of each friendship, whichever side the person is stored on', async () => {
    const [a, b, c, d] = [await makeUser(handle.db), await makeUser(handle.db), await makeUser(handle.db), await makeUser(handle.db)]
    await befriend(handle.db, a.id, b.id)
    await befriend(handle.db, c.id, a.id)
    expect([...(await loaders().friends(a.id))].sort()).toEqual([b.id, c.id].sort())
    expect([...(await loaders().friends(b.id))]).toEqual([a.id])
    expect([...(await loaders().friends(d.id))]).toEqual([])
  })

  it('showsOnline: the profile setting, on by default, and off for a person with no profile', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    await handle.db.update(profiles).set({ showOnline: false }).where(eq(profiles.userId, b.id))
    expect(await loaders().showsOnline(a.id)).toBe(true)
    expect(await loaders().showsOnline(b.id)).toBe(false)
    expect(await loaders().showsOnline('nobody')).toBe(false)
  })

  it('blocked: the admin ban, and an unknown person counts as blocked', async () => {
    const a = await makeUser(handle.db)
    const b = await makeUser(handle.db)
    await handle.db.update(user).set({ banned: true }).where(eq(user.id, b.id))
    expect(await loaders().blocked(a.id)).toBe(false)
    expect(await loaders().blocked(b.id)).toBe(true)
    expect(await loaders().blocked('nobody')).toBe(true)
  })
})

describe('liveHub', () => {
  it('is the one process hub, and sets the loaders once: a second call keeps what the hub cached', async () => {
    const a = await makeUser(handle.db)
    const id = newId()
    await handle.db.insert(conversations).values({ id, kind: 'group', name: 'G', createdBy: a.id, createdAt: new Date() })
    await handle.db.insert(conversationMembers).values({ id: newId(), conversationId: id, userId: a.id, role: 'owner', joinedAt: new Date() })
    const hub = liveHub(() => handle.db)
    expect(hub).toBe(getHub())
    expect(await hub.isMember(a.id, id)).toBe(true)
    expect(hub.cacheSize()).toBe(1)
    expect(liveHub(() => handle.db)).toBe(hub)
    expect(hub.cacheSize()).toBe(1)
  })
})
