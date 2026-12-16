import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DATA_ROUTES, type LikeResult, type LikersWire } from '../../../shared/data-api.ts'
import type { Post } from '../../../shared/domain/types.ts'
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
    expect(first.data).toEqual({ liked: true, likeCount: 1, reaction: 'like' })
    expect(await likeAlerts(a.id)).toHaveLength(1)
    expect((await likeAlerts(a.id))[0]).toMatchObject({ actorIds: [b.id], groupKey: `like:${postId}`, readAt: null })

    expect((await as(c)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: true, likeCount: 2, reaction: 'like' })
    const grouped = await likeAlerts(a.id)
    expect(grouped).toHaveLength(1)
    expect(grouped[0]!.actorIds).toEqual([c.id, b.id])

    const un = await as(c)<LikeResult>('DELETE', DATA_ROUTES.postLike(postId))
    expect(un.data).toEqual({ liked: false, likeCount: 1 })
    expect((await likeAlerts(a.id))[0]!.actorIds).toEqual([b.id])
    expect(await countOf()).toBe(1)
  })

  it('DELETE answers the top reactions that remain, and leaves them out when only like remains', async () => {
    await as(b)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' })
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    await as(d)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'wow' })
    // c leaves: fire and wow remain (tie by set order: wow before fire).
    expect((await as(c)<LikeResult>('DELETE', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false, likeCount: 2, topReactions: ['wow', 'fire'] })
    // The one who reacted with fire leaves: wow remains.
    expect((await as(b)<LikeResult>('DELETE', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false, likeCount: 1, topReactions: ['wow'] })
    // A second DELETE (nothing to remove) answers the same state.
    expect((await as(b)<LikeResult>('DELETE', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false, likeCount: 1, topReactions: ['wow'] })
    // Only like remains: no key.
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    const last = await as(d)<LikeResult>('DELETE', DATA_ROUTES.postLike(postId))
    expect(last.data).toEqual({ liked: false, likeCount: 1 })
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
    expect(res.data).toEqual({ liked: true, likeCount: 1, reaction: 'like' })
    expect(await db().select().from(notifications)).toHaveLength(0)
  })

  it('liking is idempotent: a second PUT keeps count 1, one row, one actor; DELETE twice never goes below 0', async () => {
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    const again = await as(b)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))
    expect(again.data).toEqual({ liked: true, likeCount: 1, reaction: 'like' })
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
      { liked: true, likeCount: 1, reaction: 'like' },
      { liked: true, likeCount: 1, reaction: 'like' },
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
    const refused = await as(b)('PUT', DATA_ROUTES.postLike(postId), { userId: c.id }) // the body has no such field (strict)
    expect(refused.status).toBe(400)
    expect(await likeRows()).toHaveLength(0)
    const res = await as(b)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' })
    expect(res.status).toBe(200)
    expect((await likeRows()).map((r) => r.userId)).toEqual([b.id])
  })
})

const put = (p: Person, body?: unknown) => as(p)<LikeResult>('PUT', DATA_ROUTES.postLike(postId), body)

describe('reactions on PUT /posts/:id/like (UX-spec §9.3)', () => {
  it('takes no body, {} and { reaction }: an existing row and a new like with no body read as like', async () => {
    expect((await put(b)).data).toEqual({ liked: true, likeCount: 1, reaction: 'like' })
    expect((await put(c, {})).data).toEqual({ liked: true, likeCount: 2, reaction: 'like' })
    const fire = await put(d, { reaction: 'fire' })
    expect(fire.status).toBe(200)
    expect(fire.data).toEqual({ liked: true, likeCount: 3, reaction: 'fire', topReactions: ['like', 'fire'] })
    expect((await likeRows()).map((r) => [r.userId, r.reaction]).sort()).toEqual([[b.id, 'like'], [c.id, 'like'], [d.id, 'fire']].sort())
  })

  it('refuses an unknown reaction and an unknown key with invalid_input, and writes nothing', async () => {
    for (const body of [{ reaction: 'love' }, { x: 1 }, { reaction: '' }, { reaction: 3 }]) {
      const res = await put(b, body)
      expect(res.status, JSON.stringify(body)).toBe(400)
      expect(res.error?.code).toBe('invalid_input')
    }
    expect(await likeRows()).toHaveLength(0)
    expect(await countOf()).toBe(0)
  })

  it('replacing keeps created_at and the count, adds no alert row and leaves the actor in the group', async () => {
    await put(b, { reaction: 'laugh' })
    const [before] = await likeRows()
    const [alertBefore] = await likeAlerts(a.id)
    await new Promise((r) => setTimeout(r, 15))
    const res = await put(b, { reaction: 'fire' })
    expect(res.data).toEqual({ liked: true, likeCount: 1, reaction: 'fire', topReactions: ['fire'] })
    const [after] = await likeRows()
    expect(after!.reaction).toBe('fire')
    expect(after!.createdAt.getTime()).toBe(before!.createdAt.getTime())
    expect(await countOf()).toBe(1)
    const alerts = await likeAlerts(a.id)
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({ id: alertBefore!.id, actorIds: [b.id] })
    expect(alerts[0]!.updatedAt.getTime()).toBe(alertBefore!.updatedAt.getTime()) // the group does not move
    expect(await db().select().from(notifications)).toHaveLength(1)
  })

  it('replacing back to like gives no topReactions; the same reaction twice changes nothing', async () => {
    await put(b, { reaction: 'fire' })
    expect((await put(b, { reaction: 'fire' })).data).toEqual({ liked: true, likeCount: 1, reaction: 'fire', topReactions: ['fire'] })
    expect((await put(b, { reaction: 'like' })).data).toEqual({ liked: true, likeCount: 1, reaction: 'like' })
  })

  it('does not bring a read alert back when the reaction changes', async () => {
    await put(b)
    await db().update(notifications).set({ readAt: new Date() })
    await put(b, { reaction: 'wow' })
    const alerts = await likeAlerts(a.id)
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.readAt).not.toBeNull()
  })

  it('two devices of one person reacting fire and wow at once end with one row and count 1', async () => {
    const laptop = await signInAgain(app, b)
    const results = await Promise.all([
      client(app, b.cookie)<LikeResult>('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' }),
      client(app, laptop)<LikeResult>('PUT', DATA_ROUTES.postLike(postId), { reaction: 'wow' }),
    ])
    expect(results.map((r) => r.status)).toEqual([200, 200])
    expect(await likeRows()).toHaveLength(1)
    expect(await countOf()).toBe(1)
    expect(['fire', 'wow']).toContain((await likeRows())[0]!.reaction)
    expect(await likeAlerts(a.id)).toHaveLength(1)
  })

  it('a person reacting to their own post gets no alert; unliking after a replace takes the person out of the unread group', async () => {
    await put(a, { reaction: 'fire' })
    expect(await db().select().from(notifications)).toHaveLength(0)
    await put(b, { reaction: 'laugh' })
    await put(c)
    await put(b, { reaction: 'fire' })
    expect((await likeAlerts(a.id))[0]!.actorIds).toEqual([c.id, b.id])
    await as(b)('DELETE', DATA_ROUTES.postLike(postId))
    expect((await likeAlerts(a.id))[0]!.actorIds).toEqual([c.id])
  })

  it('DELETE answers as before, and a post delete removes the rows with their reactions', async () => {
    await put(b, { reaction: 'insight' })
    expect((await as(b)<LikeResult>('DELETE', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false, likeCount: 0 })
    await put(c, { reaction: 'celebrate' })
    expect((await as(a)('DELETE', DATA_ROUTES.post(postId))).status).toBe(204)
    expect(await db().select().from(likes)).toHaveLength(0)
  })

  it('GET reports the caller reaction', async () => {
    await put(b, { reaction: 'wow' })
    expect((await as(b)('GET', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: true, reaction: 'wow' })
    expect((await as(c)('GET', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false })
  })
})

describe('GET /posts/:id/like and /likers', () => {
  it('says whether the caller likes the post', async () => {
    expect((await as(b)('GET', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false })
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    expect((await as(b)('GET', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: true, reaction: 'like' })
    expect((await as(c)('GET', DATA_ROUTES.postLike(postId))).data).toEqual({ liked: false })
  })

  it('returns at most 500 likers, the newest ones, and counts over every row', async () => {
    const start = Date.now() - 3_600_000
    const ids = Array.from({ length: 502 }, (_, i) => `u-cap-${i}`)
    await db().insert(user).values(ids.map((id) => ({ id, name: id, email: `${id}@test.invalid` })))
    try {
      await db().insert(profiles).values(ids.map((userId) => ({ userId, handle: userId })))
      // The 2 oldest have `fire`; the newest 500 are `like` except the newest, which is `wow`.
      await db()
        .insert(likes)
        .values(ids.map((userId, i) => ({ postId, userId, createdAt: new Date(start + i * 1000), reaction: i < 2 ? 'fire' : i === 501 ? 'wow' : 'like' })))
      const res = await as(a)<LikersWire>('GET', DATA_ROUTES.postLikers(postId))
      expect(res.data.items).toHaveLength(500)
      expect(res.data.items[0]!.user.id).toBe('u-cap-501')
      expect(res.data.items[0]!.reaction).toBe('wow')
      expect(res.data.items[499]!.user.id).toBe('u-cap-2')
      // The two `fire` rows are past the cap, but the counts still hold them.
      expect(res.data.counts).toEqual({ like: 499, fire: 2, wow: 1 })
    } finally {
      await db().delete(user).where(inArray(user.id, ids))
    }
  })

  it('lists likers newest first with their reaction and the count per reaction, with no email', async () => {
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    await new Promise((r) => setTimeout(r, 5))
    await as(c)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' })
    await new Promise((r) => setTimeout(r, 5))
    await as(d)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' })
    const res = await as(a)<LikersWire>('GET', DATA_ROUTES.postLikers(postId))
    expect(res.status).toBe(200)
    expect(res.data.items.map((l) => [l.user.id, l.reaction])).toEqual([[d.id, 'fire'], [c.id, 'fire'], [b.id, 'like']])
    expect(res.data.counts).toEqual({ like: 1, fire: 2 })
    expect(res.data.items[0]!.user).toMatchObject({ displayName: 'Dee Reader', role: 'member' })
    expect(res.text).not.toMatch(/email|@x\.io/i)
    expect((await as(a)('GET', DATA_ROUTES.postLikers('nope'))).status).toBe(404)
  })

  it('shows a replaced reaction in the likers list, keeping the place of the like, and an empty post has no items', async () => {
    expect((await as(a)<LikersWire>('GET', DATA_ROUTES.postLikers(postId))).data).toEqual({ items: [], counts: {} })
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    await new Promise((r) => setTimeout(r, 5))
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    await as(b)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'insight' })
    const res = await as(a)<LikersWire>('GET', DATA_ROUTES.postLikers(postId))
    expect(res.data.items.map((l) => [l.user.id, l.reaction])).toEqual([[c.id, 'like'], [b.id, 'insight']])
    expect(res.data.counts).toEqual({ like: 1, insight: 1 })
  })
})
