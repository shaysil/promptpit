import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DATA_ROUTES, type LikeResult } from '../../../shared/data-api.ts'
import type { Post, User } from '../../../shared/domain/types.ts'
import { alertPrefs, likes, notifications, posts, profiles, user } from '../../_db/schema.ts'
import { clearContent, client, signInAgain, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let a: Person, b: Person, c: Person, d: Person
let as: (p: Person) => ReturnType<typeof client>
let postId: string

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db)
  ;[a, b, c, d] = (await signUpCast(app, ['Owner Admin', 'Ben Reader', 'Cy Reader', 'Dee Reader'])) as [Person, Person, Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await clearContent(handle.db)
  postId = (await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'like me' })).data.id
})

const db = () => handle.db
const likeRows = () => db().select().from(likes).where(eq(likes.postId, postId))
const countOf = async () => (await db().select().from(posts).where(eq(posts.id, postId)))[0]!.likeCount
/** The recipient's like alerts for the post. */
const likeAlerts = (recipientId: string) =>
  db()
    .select()
    .from(notifications)
    .where(and(eq(notifications.recipientId, recipientId), eq(notifications.type, 'like'), eq(notifications.postId, postId)))

describe('PUT and DELETE /posts/:id/like', () => {
  it('B likes: count 1 and A has the group [B]; C likes: [C, B]; C unlikes: [B]', async () => {
    const first = await as(b)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))
    expect(first.status).toBe(200)
    expect(first.data).toEqual({ liked: true, likeCount: 1 })
    expect(await likeAlerts(a.id)).toHaveLength(1)
    expect((await likeAlerts(a.id))[0]).toMatchObject({ actorIds: [b.id], groupKey: `like:${postId}`, readAt: null })

    expect((await as(c)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: true, likeCount: 2 })
    const grouped = await likeAlerts(a.id)
    expect(grouped).toHaveLength(1)
    expect(grouped[0]!.actorIds).toEqual([c.id, b.id])

    const un = await as(c)<LikeResult>('DELETE', DATA_ROUTES.postLike(postId))
    expect(un.data).toEqual({ liked: false, likeCount: 1 })
    expect((await likeAlerts(a.id))[0]!.actorIds).toEqual([b.id])
    expect(await countOf()).toBe(1)
  })

  it('deletes the unread group when the last actor unlikes', async () => {
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    await as(b)('DELETE', DATA_ROUTES.postLike(postId))
    expect(await likeAlerts(a.id)).toHaveLength(0)
    expect(await countOf()).toBe(0)
  })

  it('moves the group up when someone else likes (updatedAt moves, createdAt does not)', async () => {
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    const [before] = await likeAlerts(a.id)
    await new Promise((r) => setTimeout(r, 15))
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    const [after] = await likeAlerts(a.id)
    expect(after!.id).toBe(before!.id)
    expect(after!.createdAt.getTime()).toBe(before!.createdAt.getTime())
    expect(after!.updatedAt.getTime()).toBeGreaterThan(before!.updatedAt.getTime())
  })

  it('a person liking their own post creates no alert', async () => {
    const res = await as(a)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))
    expect(res.data).toEqual({ liked: true, likeCount: 1 })
    expect(await db().select().from(notifications)).toHaveLength(0)
  })

  it('liking is idempotent: a second PUT keeps count 1, one row, one actor; DELETE twice never goes below 0', async () => {
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    const again = await as(b)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))
    expect(again.data).toEqual({ liked: true, likeCount: 1 })
    expect(await likeRows()).toHaveLength(1)
    expect((await likeAlerts(a.id))[0]!.actorIds).toEqual([b.id])

    expect((await as(b)<LikeResult>('DELETE', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false, likeCount: 0 })
    expect((await as(b)<LikeResult>('DELETE', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false, likeCount: 0 })
    expect(await countOf()).toBe(0)
  })

  it('a repeated like does not bring a read alert back, and a later like starts a new unread group', async () => {
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    await db().update(notifications).set({ readAt: new Date() })
    await as(b)('PUT', DATA_ROUTES.postLike(postId)) // already liked: nothing happens
    expect(await likeAlerts(a.id)).toHaveLength(1)
    expect((await likeAlerts(a.id))[0]!.readAt).not.toBeNull()
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    const rows = await likeAlerts(a.id)
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.readAt === null)!.actorIds).toEqual([c.id])
    // Unliking after the group was read leaves the read alert alone.
    await as(b)('DELETE', DATA_ROUTES.postLike(postId))
    expect((await likeAlerts(a.id)).find((r) => r.readAt !== null)!.actorIds).toEqual([b.id])
  })

  it('creates no alert when the post owner turned like alerts off, but the like and count still happen', async () => {
    await db().update(alertPrefs).set({ like: false }).where(eq(alertPrefs.userId, a.id))
    expect((await as(b)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))).data.likeCount).toBe(1)
    expect(await likeAlerts(a.id)).toHaveLength(0)
  })

  it('two devices of one person liking at the same moment: one like row, likeCount 1, group [B] (Review focus 6)', async () => {
    const phone = b.cookie
    const laptop = await signInAgain(app, b)
    expect(laptop).not.toBe(phone)
    const results = await Promise.all([
      client(app, phone)<LikeResult>('PUT', DATA_ROUTES.postLike(postId)),
      client(app, laptop)<LikeResult>('PUT', DATA_ROUTES.postLike(postId)),
    ])
    expect(results.map((r) => r.status)).toEqual([200, 200])
    expect(results.map((r) => r.data)).toEqual([
      { liked: true, likeCount: 1 },
      { liked: true, likeCount: 1 },
    ])
    expect(await likeRows()).toHaveLength(1)
    expect(await countOf()).toBe(1)
    const groups = await likeAlerts(a.id)
    expect(groups).toHaveLength(1)
    expect(groups[0]!.actorIds).toEqual([b.id])
  })

  it('Promise.all([PUT, DELETE, PUT]) by B leaves likeCount equal to the number of like rows (Review focus 5)', async () => {
    for (let round = 0; round < 6; round++) {
      await Promise.all([
        as(b)('PUT', DATA_ROUTES.postLike(postId)),
        as(b)('DELETE', DATA_ROUTES.postLike(postId)),
        as(b)('PUT', DATA_ROUTES.postLike(postId)),
      ])
      expect(await countOf(), `round ${round}`).toBe((await likeRows()).length)
      const groups = await likeAlerts(a.id)
      // Either B ended up liking (one alert listing B once) or not (no alert).
      expect(groups.flatMap((g) => g.actorIds).length).toBe((await likeRows()).length)
    }
  })

  it('three people liking at once: count 3 and one alert group naming all three', async () => {
    const results = await Promise.all([b, c, d].map((p) => as(p)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))))
    expect(results.every((r) => r.status === 200)).toBe(true)
    expect(await countOf()).toBe(3)
    const groups = await likeAlerts(a.id)
    expect(groups).toHaveLength(1)
    expect([...groups[0]!.actorIds].sort()).toEqual([b.id, c.id, d.id].sort())
  })

  it('likes and unlikes by several people at once keep the count equal to the rows', async () => {
    await Promise.all([b, c, d].map((p) => as(p)('PUT', DATA_ROUTES.postLike(postId))))
    await Promise.all([
      as(b)('DELETE', DATA_ROUTES.postLike(postId)),
      as(c)('DELETE', DATA_ROUTES.postLike(postId)),
      as(d)('PUT', DATA_ROUTES.postLike(postId)),
      as(a)('PUT', DATA_ROUTES.postLike(postId)),
    ])
    expect(await countOf()).toBe((await likeRows()).length)
    expect(await countOf()).toBe(2)
    expect((await likeAlerts(a.id))[0]!.actorIds).toEqual([d.id])
  })

  it('is 404 for a post that does not exist, and 404 if the post is deleted while liking (no like row left behind)', async () => {
    expect((await as(b)('PUT', DATA_ROUTES.postLike('nope'))).status).toBe(404)
    expect((await as(b)('DELETE', DATA_ROUTES.postLike('nope'))).status).toBe(404)
    expect((await as(b)('GET', DATA_ROUTES.postLike('nope'))).status).toBe(404)
    const results = await Promise.all([as(b)('PUT', DATA_ROUTES.postLike(postId)), as(a)('DELETE', DATA_ROUTES.post(postId))])
    expect(results[1]!.status).toBe(204)
    expect([200, 404]).toContain(results[0]!.status)
    expect(await db().select().from(likes)).toHaveLength(0)
    expect(await db().select().from(notifications)).toHaveLength(0)
  })

  it('takes the person from the session: there is no way to like as somebody else', async () => {
    const res = await as(b)('PUT', DATA_ROUTES.postLike(postId), { userId: c.id })
    expect(res.status).toBe(200)
    expect((await likeRows()).map((r) => r.userId)).toEqual([b.id])
  })
})

describe('GET /posts/:id/like and /likers', () => {
  it('says whether the caller likes the post', async () => {
    expect((await as(b)('GET', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false })
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    expect((await as(b)('GET', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: true })
    expect((await as(c)('GET', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false })
  })

  it('returns at most 500 likers, the newest ones', async () => {
    const start = Date.now() - 3_600_000
    const ids = Array.from({ length: 502 }, (_, i) => `u-cap-${i}`)
    await db().insert(user).values(ids.map((id) => ({ id, name: id, email: `${id}@test.invalid` })))
    try {
      await db().insert(profiles).values(ids.map((userId) => ({ userId, handle: userId })))
      await db().insert(likes).values(ids.map((userId, i) => ({ postId, userId, createdAt: new Date(start + i * 1000) })))
      const res = await as(a)<User[]>('GET', DATA_ROUTES.postLikers(postId))
      expect(res.data).toHaveLength(500)
      expect(res.data[0]!.id).toBe('u-cap-501')
      expect(res.data[499]!.id).toBe('u-cap-2')
    } finally {
      await db().delete(user).where(inArray(user.id, ids))
    }
  })

  it('lists likers newest first as users, with no email', async () => {
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    await new Promise((r) => setTimeout(r, 5))
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    await new Promise((r) => setTimeout(r, 5))
    await as(d)('PUT', DATA_ROUTES.postLike(postId))
    const res = await as(a)<User[]>('GET', DATA_ROUTES.postLikers(postId))
    expect(res.status).toBe(200)
    expect(res.data.map((u) => u.id)).toEqual([d.id, c.id, b.id])
    expect(res.data[0]).toMatchObject({ displayName: 'Dee Reader', role: 'member' })
    expect(res.text).not.toMatch(/email|@x\.io/i)
    expect((await as(a)('GET', DATA_ROUTES.postLikers('nope'))).status).toBe(404)
  })
})
