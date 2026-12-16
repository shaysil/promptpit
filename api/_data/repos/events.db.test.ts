import { and, eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { alertPrefs, notifications } from '../../_db/schema.ts'
import { createTestDb, resetTestDb } from '../../_test/db.ts'
import { befriend, makePost, makeUser } from '../../_test/factories.ts'
import { notify, notifyFriendsOfPost, RATE, retract } from './events.ts'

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

const db = () => handle.db
const T0 = new Date('2026-12-07T10:00:00Z')
const later = (minutes: number) => new Date(T0.getTime() + minutes * 60_000)

async function world() {
  const [owner, x, y] = await Promise.all([makeUser(db(), { handle: 'owner' }), makeUser(db(), { handle: 'x' }), makeUser(db(), { handle: 'y' })])
  const post = await makePost(db(), owner!.id)
  return { owner: owner!, x: x!, y: y!, post }
}
const all = () => db().select().from(notifications)

describe('RATE', () => {
  it('is 10 posts, 30 comments and 20 friend requests per 10 minutes, and 60 chat messages a minute', () => {
    expect(RATE).toEqual({ posts: { max: 10, windowMin: 10 }, comments: { max: 30, windowMin: 10 }, friendRequests: { max: 20, windowMin: 10 }, messages: { max: 60, windowMin: 1 } })
  })
})

describe('notify', () => {
  it('groups likes of one post into one unread row, newest actor first, and moves it up', async () => {
    const { owner, x, y, post } = await world()
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: x.id, postId: post.id }, T0))
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: y.id, postId: post.id }, later(5)))
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: x.id, postId: post.id }, later(9))) // x again: moves to the front, no duplicate
    const rows = await all()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ actorIds: [x.id, y.id], groupKey: `like:${post.id}`, type: 'like', readAt: null })
    expect(rows[0]!.createdAt.getTime()).toBe(T0.getTime())
    expect(rows[0]!.updatedAt.getTime()).toBe(later(9).getTime())
  })

  it('keeps likes and comments of the same post apart, and different posts apart', async () => {
    const { owner, x, post } = await world()
    const other = await makePost(db(), owner.id)
    for (const [type, postId] of [['like', post.id], ['comment', post.id], ['like', other.id]] as const) {
      await db().transaction((tx) => notify(tx, { recipientId: owner.id, type, actorId: x.id, postId }, T0))
    }
    expect((await all()).map((r) => r.groupKey).sort()).toEqual([`comment:${post.id}`, `like:${post.id}`, `like:${other.id}`].sort())
  })

  it('skips your own action', async () => {
    const { owner, post } = await world()
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: owner.id, postId: post.id }, T0))
    expect(await all()).toHaveLength(0)
  })

  it('skips a type the recipient turned off (a missing preferences row counts as on)', async () => {
    const { owner, x, post } = await world()
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: x.id, postId: post.id }, T0)) // no prefs row: on
    expect(await all()).toHaveLength(1)
    await db().insert(alertPrefs).values({ userId: owner.id, like: false })
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'comment', actorId: x.id, postId: post.id }, T0)) // comment still on
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: x.id, postId: post.id }, later(1))) // like off
    expect((await all()).map((r) => r.type).sort()).toEqual(['comment', 'like'])
    expect((await all()).find((r) => r.type === 'like')!.updatedAt.getTime()).toBe(T0.getTime())
  })

  it('groups listing_saved alerts by listing, and honours the two market preferences (MK.4)', async () => {
    const { owner, x, y, post } = await world()
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'listing_saved', actorId: x.id, postId: post.id }, T0))
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'listing_saved', actorId: y.id, postId: post.id }, later(1)))
    let rows = await all()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ type: 'listing_saved', actorIds: [y.id, x.id], groupKey: `listing_saved:${post.id}` })
    await db().insert(alertPrefs).values({ userId: owner.id, listingSaved: false })
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'listing_saved', actorId: x.id, postId: post.id }, later(2)))
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'listing_reviewed', actorId: x.id, postId: post.id }, later(3))) // still on
    rows = await all()
    expect(rows.map((r) => r.type).sort()).toEqual(['listing_reviewed', 'listing_saved'])
    expect(rows.find((r) => r.type === 'listing_saved')!.actorIds).toEqual([y.id, x.id]) // the off preference added nobody
    await db().update(alertPrefs).set({ listingReviewed: false }).where(eq(alertPrefs.userId, owner.id))
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'listing_reviewed', actorId: y.id, postId: post.id }, later(4)))
    expect((await all()).filter((r) => r.type === 'listing_reviewed')).toHaveLength(1)
  })

  it('starts a new group after the old one was read', async () => {
    const { owner, x, y, post } = await world()
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: x.id, postId: post.id }, T0))
    await db().update(notifications).set({ readAt: later(1) })
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: y.id, postId: post.id }, later(2)))
    const rows = await all()
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.readAt === null)!.actorIds).toEqual([y.id])
  })

  it('never merges the types without a group key (friend_post inserts one row per event)', async () => {
    const { owner, x, post } = await world()
    for (let i = 0; i < 2; i++) {
      await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'friend_post', actorId: x.id, postId: post.id }, later(i)))
    }
    expect(await all()).toHaveLength(2)
  })

  it('many writers racing to open one group end with one row naming all of them', async () => {
    const { owner, post } = await world()
    const actors = await Promise.all(Array.from({ length: 6 }, (_, i) => makeUser(db(), { handle: `racer-${i}` })))
    await Promise.all(
      actors.map((actor) => db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'comment', actorId: actor.id, postId: post.id }, T0))),
    )
    const rows = await all()
    expect(rows).toHaveLength(1)
    expect([...rows[0]!.actorIds].sort()).toEqual(actors.map((a) => a.id).sort())
  })

  it('only swallows the unread-group conflict: any other unique violation surfaces', async () => {
    const { owner, x, y, post } = await world()
    await db().execute(sql`create unique index test_one_alert_per_post on notifications (post_id)`)
    try {
      await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: x.id, postId: post.id }, T0))
      const error = await db()
        .transaction((tx) => notify(tx, { recipientId: y.id, type: 'like', actorId: x.id, postId: post.id }, T0))
        .then(
          () => undefined,
          (e: unknown) => e as { cause?: { code?: string; constraint?: string } },
        )
      expect(error?.cause).toMatchObject({ code: '23505', constraint: 'test_one_alert_per_post' })
    } finally {
      await db().execute(sql`drop index test_one_alert_per_post`)
    }
  })

  it('writes in the caller transaction: a rollback leaves no alert', async () => {
    const { owner, x, post } = await world()
    await expect(
      db().transaction(async (tx) => {
        await notify(tx, { recipientId: owner.id, type: 'like', actorId: x.id, postId: post.id }, T0)
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(await all()).toHaveLength(0)
  })
})

describe('retract', () => {
  it('removes one actor and deletes the group when none is left', async () => {
    const { owner, x, y, post } = await world()
    for (const actor of [x, y]) await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: actor.id, postId: post.id }, T0))
    await db().transaction((tx) => retract(tx, { recipientId: owner.id, type: 'like', postId: post.id, actorId: y.id }))
    expect((await all())[0]!.actorIds).toEqual([x.id])
    await db().transaction((tx) => retract(tx, { recipientId: owner.id, type: 'like', postId: post.id, actorId: x.id }))
    expect(await all()).toHaveLength(0)
  })

  it('does nothing for an actor not in the group, a missing group, a read group or the other type', async () => {
    const { owner, x, y, post } = await world()
    await db().transaction((tx) => retract(tx, { recipientId: owner.id, type: 'like', postId: post.id, actorId: x.id }))
    await db().transaction((tx) => notify(tx, { recipientId: owner.id, type: 'like', actorId: x.id, postId: post.id }, T0))
    await db().transaction((tx) => retract(tx, { recipientId: owner.id, type: 'like', postId: post.id, actorId: y.id }))
    await db().transaction((tx) => retract(tx, { recipientId: owner.id, type: 'comment', postId: post.id, actorId: x.id }))
    expect((await all())[0]!.actorIds).toEqual([x.id])
    await db().update(notifications).set({ readAt: later(1) })
    await db().transaction((tx) => retract(tx, { recipientId: owner.id, type: 'like', postId: post.id, actorId: x.id }))
    expect(await all()).toHaveLength(1)
  })
})

describe('notifyFriendsOfPost', () => {
  it('alerts friends from either side of the friendship, skipping those with the preference off and strangers', async () => {
    const { owner, x, y, post } = await world()
    const stranger = await makeUser(db(), { handle: 'stranger' })
    await befriend(db(), owner.id, x.id)
    await befriend(db(), y.id, owner.id)
    await db().insert(alertPrefs).values({ userId: y.id, friendPost: false })
    const n = await db().transaction((tx) => notifyFriendsOfPost(tx, owner.id, post.id, T0))
    expect(n).toBe(1)
    const rows = await all()
    expect(rows.map((r) => r.recipientId)).toEqual([x.id])
    expect(rows[0]).toMatchObject({ type: 'friend_post', actorIds: [owner.id], postId: post.id, groupKey: null })
    expect(rows.some((r) => r.recipientId === stranger.id)).toBe(false)
    expect(await db().transaction((tx) => notifyFriendsOfPost(tx, stranger.id, post.id, T0))).toBe(0)
    expect(await db().select().from(notifications).where(and(eq(notifications.recipientId, owner.id)))).toHaveLength(0)
  })
})
