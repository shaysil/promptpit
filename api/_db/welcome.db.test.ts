import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { pairOf } from '../../shared/rules/friends.ts'
import { createTestDb, resetTestDb } from '../_test/db.ts'
import { makeUser } from '../_test/factories.ts'
import { friendRequests, friendships, notifications, profiles } from './schema.ts'
import { applyWelcomePackage, seed, unseed, WELCOME_PACKAGE } from './seed/index.ts'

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
const count = async (table: string) => Number((await handle.db.$client.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n)

describe('applyWelcomePackage', () => {
  it('gives a new user 4 friends, 1 pending incoming request and its alert, all seed rows', async () => {
    await seed(handle.db, NOW)
    const me = await makeUser(handle.db)
    const before = { friendships: await count('friendships'), requests: await count('friend_requests'), notifications: await count('notifications') }

    const result = await applyWelcomePackage(handle.db, me.id, NOW)
    expect(result).toEqual({ friends: 4, requests: 1 })

    const mineOnly = (await handle.db.select().from(friendships)).filter((f) => f.userA === me.id || f.userB === me.id)
    expect(mineOnly).toHaveLength(4)
    expect(mineOnly.map((f) => (f.userA === me.id ? f.userB : f.userA)).sort()).toEqual([...WELCOME_PACKAGE.friends].sort())
    for (const f of mineOnly) expect(f).toMatchObject({ ...pairOf(f.userA, f.userB), isSeed: true })

    const [request] = await handle.db.select().from(friendRequests).where(eq(friendRequests.toId, me.id))
    expect(request).toMatchObject({ fromId: WELCOME_PACKAGE.requestFrom, toId: me.id, status: 'pending', isSeed: true })

    const [alert] = await handle.db.select().from(notifications).where(eq(notifications.recipientId, me.id))
    expect(alert).toMatchObject({
      type: 'friend_request',
      actorIds: [WELCOME_PACKAGE.requestFrom],
      requestId: request.id,
      readAt: null,
      isSeed: true,
    })

    expect(await count('friendships')).toBe(before.friendships + 4)
    expect(await count('friend_requests')).toBe(before.requests + 1)
    expect(await count('notifications')).toBe(before.notifications + 1)
  })

  it('adds nothing on a second call, even after the request was answered', async () => {
    await seed(handle.db, NOW)
    const me = await makeUser(handle.db)
    await applyWelcomePackage(handle.db, me.id, NOW)
    await handle.db.update(friendRequests).set({ status: 'declined' }).where(eq(friendRequests.toId, me.id))
    const snapshot = [await count('friendships'), await count('friend_requests'), await count('notifications')]

    expect(await applyWelcomePackage(handle.db, me.id, new Date(NOW.getTime() + 60_000))).toEqual({ friends: 0, requests: 0 })
    expect([await count('friendships'), await count('friend_requests'), await count('notifications')]).toEqual(snapshot)
    expect((await handle.db.select().from(friendRequests).where(eq(friendRequests.toId, me.id)))[0].status).toBe('declined')
  })

  it('is atomic on its own: a failure part-way leaves no friendships behind', async () => {
    await seed(handle.db, NOW)
    const me = await makeUser(handle.db)
    const before = await count('friendships')
    // A different pending request from the same person: the welcome request then clashes on the pending-pair index,
    // after the friendships were inserted.
    await handle.db.insert(friendRequests).values({ id: 'other', fromId: WELCOME_PACKAGE.requestFrom, toId: me.id, status: 'pending' })
    await expect(applyWelcomePackage(handle.db, me.id, NOW)).rejects.toThrow()
    expect(await count('friendships')).toBe(before)
  })

  it('does nothing on an unseeded database', async () => {
    const me = await makeUser(handle.db)
    expect(await applyWelcomePackage(handle.db, me.id, NOW)).toEqual({ friends: 0, requests: 0 })
    expect(await count('friendships')).toBe(0)
    expect(await count('friend_requests')).toBe(0)
    expect(await count('notifications')).toBe(0)
  })

  it('skips seed people who are gone', async () => {
    await seed(handle.db, NOW)
    await handle.db.delete(profiles).where(eq(profiles.userId, WELCOME_PACKAGE.friends[0]))
    // The user row is still there, but without a seed profile the person is not a seed person any more.
    const me = await makeUser(handle.db)
    expect(await applyWelcomePackage(handle.db, me.id, NOW)).toEqual({ friends: 3, requests: 1 })
  })

  it('works inside a transaction, and rolls back with it', async () => {
    await seed(handle.db, NOW)
    const me = await makeUser(handle.db)
    await expect(
      handle.db.transaction(async (tx) => {
        expect(await applyWelcomePackage(tx, me.id, NOW)).toEqual({ friends: 4, requests: 1 })
        throw new Error('sign-up failed')
      }),
    ).rejects.toThrow('sign-up failed')
    expect(await applyWelcomePackage(handle.db, me.id, NOW)).toEqual({ friends: 4, requests: 1 })
  })

  it('is removed by unseed along with the rest of the seed', async () => {
    await seed(handle.db, NOW)
    const me = await makeUser(handle.db)
    await applyWelcomePackage(handle.db, me.id, NOW)
    await unseed(handle.db)
    expect(await count('friendships')).toBe(0)
    expect(await count('friend_requests')).toBe(0)
    expect(await count('notifications')).toBe(0)
    expect(await count('"user"')).toBe(1)
  })
})
