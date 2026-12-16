// Alert and alert-preference routes (PLAN M2.9, SPEC §6.10, §6.11; Review focus 9).
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DATA_ROUTES, type NotificationWire, type UnreadCount } from '../../../shared/data-api.ts'
import type { AlertPrefs, Comment, FriendRequest, Post } from '../../../shared/domain/types.ts'
import { alertPrefs, notifications } from '../../_db/schema.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let a: Person, b: Person, c: Person
let as: (p: Person) => ReturnType<typeof client>
let postId: string

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db)
  ;[a, b, c] = (await signUpCast(app, ['Ann One', 'Bob Two', 'Cat Three'])) as [Person, Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await clearContent(handle.db)
  postId = (await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'hello' })).data.id
})

const list = (p: Person, limit?: number) => as(p)<NotificationWire[]>('GET', DATA_ROUTES.notifications(limit))
const unread = async (p: Person) => (await as(p)<UnreadCount>('GET', DATA_ROUTES.unreadCount())).data.count
const rowOf = async (id: string) => (await handle.db.select().from(notifications).where(eq(notifications.id, id)))[0]!

/** B and C like A's post (one group), then B sends A a request (a second, newer alert). */
async function twoAlerts() {
  await as(b)('PUT', DATA_ROUTES.postLike(postId))
  await as(c)('PUT', DATA_ROUTES.postLike(postId))
  await new Promise((r) => setTimeout(r, 10))
  await as(b)('POST', DATA_ROUTES.friendRequests(), { toId: a.id })
}

describe('notifications', () => {
  it('lists only the caller’s, newest first, and counts a group once', async () => {
    await twoAlerts()
    const mine = await list(a)
    expect(mine.status).toBe(200)
    expect(mine.data.map((n) => n.type)).toEqual(['friend_request', 'like'])
    expect(mine.data.every((n) => n.recipientId === a.id)).toBe(true)
    expect(mine.data[1]!.actorIds).toEqual([c.id, b.id])
    expect(mine.text).not.toMatch(/email|@x\.io/)
    expect(await unread(a)).toBe(2)
    expect((await list(b)).data).toEqual([])
    expect(await unread(b)).toBe(0)
    expect((await list(a, 1)).data.map((n) => n.type)).toEqual(['friend_request'])
    expect((await list(a, 101)).status).toBe(400)
  })

  it('marks one read, keeping its place and its first read time', async () => {
    await twoAlerts()
    const like = (await list(a)).data[1]!
    expect((await as(a)('POST', DATA_ROUTES.notificationRead(like.id))).status).toBe(204)
    const first = await rowOf(like.id)
    expect(first.readAt).not.toBeNull()
    expect(first.updatedAt.toISOString()).toBe(like.updatedAt)
    expect((await as(a)('POST', DATA_ROUTES.notificationRead(like.id))).status).toBe(204)
    expect((await rowOf(like.id)).readAt).toEqual(first.readAt)
    expect(await unread(a)).toBe(1)
  })

  it('somebody else’s alert is 404 to mark and stays unread', async () => {
    await twoAlerts()
    const id = (await list(a)).data[0]!.id
    for (const actor of [b, c]) {
      expect((await as(actor)('POST', DATA_ROUTES.notificationRead(id))).status).toBe(404)
    }
    expect((await rowOf(id)).readAt).toBeNull()
    expect((await as(a)('POST', DATA_ROUTES.notificationRead('nope'))).status).toBe(404)
  })

  it('read-all clears the caller’s count and nobody else’s', async () => {
    await twoAlerts()
    await as(a)('POST', DATA_ROUTES.friendRequests(), { toId: c.id })
    expect((await as(a)('POST', DATA_ROUTES.notificationsReadAll())).status).toBe(204)
    expect(await unread(a)).toBe(0)
    expect(await unread(c)).toBe(1)
  })
})

describe('the quote of a comment alert', () => {
  const pause = () => new Promise((r) => setTimeout(r, 10))
  const comment = async (p: Person, body: string) =>
    (await as(p)<Comment>('POST', DATA_ROUTES.postComments(postId), { body })).data
  const quotes = async () => (await list(a)).data.map((n) => n.quote)

  it('is the newest comment of its people, cut to 200 characters; other types have none', async () => {
    await comment(b, 'first from Bob')
    await pause()
    await comment(c, 'שאלה מ-Cat')
    expect(await quotes()).toEqual(['שאלה מ-Cat'])
    await pause()
    await comment(b, '🙂'.repeat(250))
    expect(await quotes()).toEqual(['🙂'.repeat(200)])
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    const like = (await list(a)).data.find((n) => n.type === 'like')!
    expect(like).not.toHaveProperty('quote')
  })

  it('stays with its own alert once read, and follows a deleted comment', async () => {
    await comment(b, 'old')
    await as(a)('POST', DATA_ROUTES.notificationsReadAll())
    await pause()
    await comment(c, 'kept')
    await pause()
    const gone = await comment(b, 'newer')
    expect(await quotes()).toEqual(['newer', 'old'])
    await as(b)('DELETE', DATA_ROUTES.comment(gone.id))
    expect(await quotes()).toEqual(['kept', 'old'])
  })

  it('never reaches back to a comment from before the alert', async () => {
    await comment(b, 'old')
    await as(a)('POST', DATA_ROUTES.notificationsReadAll())
    await pause()
    const gone = await comment(b, 'newer')
    await as(b)('DELETE', DATA_ROUTES.comment(gone.id))
    // Bob still has a comment on the post, so the unread alert stays, with nothing of its own to quote.
    expect(await quotes()).toEqual([undefined, 'old'])
  })

  it('is never a comment by someone outside its people, like the owner replying', async () => {
    await comment(b, 'from Bob')
    await pause()
    await comment(a, 'owner replies')
    await pause()
    const gone = await comment(c, 'from Cat')
    expect(await quotes()).toEqual(['from Cat'])
    // The reply now lies inside the alert's time span, and is the newest comment in it.
    await as(c)('DELETE', DATA_ROUTES.comment(gone.id))
    expect(await quotes()).toEqual(['from Bob'])
  })
})

describe('request status on alerts', () => {
  const statuses = async (p: Person) => (await list(p)).data.map((n) => [n.type, n.requestStatus])
  const sendTo = async (from: Person, to: Person) =>
    (await as(from)<FriendRequest>('POST', DATA_ROUTES.friendRequests(), { toId: to.id })).data

  it('is pending while the request waits and accepted afterwards, also after an unfriend', async () => {
    const request = await sendTo(b, a)
    expect(await statuses(a)).toEqual([['friend_request', 'pending']])
    await as(a)('POST', DATA_ROUTES.friendRequestAccept(request.id))
    expect(await statuses(a)).toEqual([['friend_request', 'accepted']])
    expect(await statuses(b)).toEqual([['friend_accept', 'accepted']])
    await as(b)('DELETE', DATA_ROUTES.friend(a.id))
    // Only `pending` offers Accept.
    expect(await statuses(a)).toEqual([['friend_request', 'accepted']])
  })

  it('is absent on alerts that have no request', async () => {
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    const [like] = (await list(a)).data
    expect(like!.type).toBe('like')
    expect(like).not.toHaveProperty('requestStatus')
  })
})

describe('alert preferences', () => {
  const allOn = () => ({ userId: a.id, like: true, comment: true, friend_request: true, friend_accept: true, friend_post: true, mention: true, listing_saved: true, listing_reviewed: true })

  it('reads all on, also without a row', async () => {
    expect((await as(a)<AlertPrefs>('GET', DATA_ROUTES.alertPrefs())).data).toEqual(allOn())
    await handle.db.delete(alertPrefs).where(eq(alertPrefs.userId, a.id))
    expect((await as(a)<AlertPrefs>('GET', DATA_ROUTES.alertPrefs())).data).toEqual(allOn())
    // PATCH works without a row too.
    const patched = await as(a)<AlertPrefs>('PATCH', DATA_ROUTES.alertPrefs(), { friend_post: false })
    expect(patched.data).toEqual({ ...allOn(), friend_post: false })
  })

  it('PATCH merges, and a type that is off creates no alert', async () => {
    const res = await as(a)<AlertPrefs>('PATCH', DATA_ROUTES.alertPrefs(), { like: false })
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ ...allOn(), like: false })
    const next = await as(a)<AlertPrefs>('PATCH', DATA_ROUTES.alertPrefs(), { comment: false })
    expect(next.data).toEqual({ ...allOn(), like: false, comment: false })
    expect((await as(a)<AlertPrefs>('PATCH', DATA_ROUTES.alertPrefs(), {})).data).toEqual(next.data)
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    expect((await list(a)).data).toEqual([])
    expect((await as(b)<AlertPrefs>('GET', DATA_ROUTES.alertPrefs())).data.like).toBe(true)
  })

  it('PATCH reads and writes both market alert columns (MK.4; the off-pref suppression is in events.db.test.ts)', async () => {
    const res = await as(a)<AlertPrefs>('PATCH', DATA_ROUTES.alertPrefs(), { listing_saved: false })
    expect(res.data).toEqual({ ...allOn(), listing_saved: false })
    expect((await as(a)<AlertPrefs>('GET', DATA_ROUTES.alertPrefs())).data).toEqual({ ...allOn(), listing_saved: false })
    const both = await as(a)<AlertPrefs>('PATCH', DATA_ROUTES.alertPrefs(), { listing_reviewed: false })
    expect(both.data).toEqual({ ...allOn(), listing_saved: false, listing_reviewed: false })
    const [row] = await handle.db.select().from(alertPrefs).where(eq(alertPrefs.userId, a.id))
    expect(row).toMatchObject({ listingSaved: false, listingReviewed: false, like: true })
    expect((await as(b)<AlertPrefs>('GET', DATA_ROUTES.alertPrefs())).data).toEqual({ ...allOn(), userId: b.id })
  })

  it('refuses another person’s id or a non-boolean', async () => {
    expect((await as(a)('PATCH', DATA_ROUTES.alertPrefs(), { userId: b.id, like: false })).status).toBe(400)
    expect((await as(a)('PATCH', DATA_ROUTES.alertPrefs(), { like: 'no' })).status).toBe(400)
  })
})

describe('mention alerts (IM-spec §5)', () => {
  const tok = (p: Person) => `<@${p.id}>`

  it('lists a mention of a post and of a comment with their ids, newest first, never grouped', async () => {
    const made = await as(b)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: `hi ${tok(a)}` })
    const comment = await as(c)<Comment>('POST', DATA_ROUTES.postComments(made.data.id), { body: `cc ${tok(a)}` })
    const mine = (await list(a)).data
    expect(mine.map((n) => n.type)).toEqual(['mention', 'mention'])
    expect(mine[0]).toMatchObject({ actorIds: [c.id], postId: made.data.id, commentId: comment.data.id })
    expect(mine[1]).toMatchObject({ actorIds: [b.id], postId: made.data.id })
    expect(mine[1]).not.toHaveProperty('commentId')
    expect(mine[0]).not.toHaveProperty('groupKey')
    expect(await unread(a)).toBe(2)
  })

  it('PATCH sets mention alone; off means no mention alert is created', async () => {
    const res = await as(a)<AlertPrefs>('PATCH', DATA_ROUTES.alertPrefs(), { mention: false })
    expect(res.data).toMatchObject({ mention: false, like: true, comment: true })
    await as(b)('POST', DATA_ROUTES.postComments(postId), { body: `hey ${tok(a)}` })
    expect((await list(a)).data.map((n) => n.type)).toEqual(['comment'])
  })

  it('cuts a comment alert quote at 200 characters without leaving half a token, and keeps a whole token', async () => {
    await as(b)('POST', DATA_ROUTES.postComments(postId), { body: 'x'.repeat(190) + tok(c) })
    let [alert] = (await list(a)).data
    expect(alert!.quote).toBe('x'.repeat(190))
    await as(a)('POST', DATA_ROUTES.notificationsReadAll())
    await as(c)('POST', DATA_ROUTES.postComments(postId), { body: 'y'.repeat(169) + tok(b) + ' t' })
    ;[alert] = (await list(a)).data
    expect(alert!.quote).toBe('y'.repeat(169) + tok(b) + ' t')
    await as(a)('POST', DATA_ROUTES.notificationsReadAll())
    await as(b)('POST', DATA_ROUTES.postComments(postId), { body: 'z'.repeat(199) + tok(c) })
    ;[alert] = (await list(a)).data
    expect(alert!.quote).toBe('z'.repeat(199))
    expect(alert!.quote).not.toMatch(/<@?[0-9A-Z]*$/)
  })
})

describe('the reaction of a like alert (UX-spec §8.7, §9.3)', () => {
  const react = (p: Person, reaction?: string) => as(p)('PUT', DATA_ROUTES.postLike(postId), reaction ? { reaction } : undefined)
  const likeAlert = async () => (await list(a)).data.find((n) => n.type === 'like')!

  it('is absent when everyone used like, and for every other alert type', async () => {
    await react(b)
    await react(c)
    await as(b)('POST', DATA_ROUTES.friendRequests(), { toId: a.id })
    const all = (await list(a)).data
    expect(all.find((n) => n.type === 'like')).not.toHaveProperty('reaction')
    for (const n of all.filter((x) => x.type !== 'like')) expect(n).not.toHaveProperty('reaction')
  })

  it('is the one reaction when every actor used it, and mixed when they differ', async () => {
    await react(b, 'fire')
    expect(await likeAlert()).toMatchObject({ reaction: 'fire', actorIds: [b.id] })
    await react(c, 'fire')
    expect(await likeAlert()).toMatchObject({ reaction: 'fire', actorIds: [c.id, b.id] })
    await react(c, 'wow')
    expect((await likeAlert()).reaction).toBe('mixed')
  })

  it('is mixed when one actor used like and another used a reaction', async () => {
    await react(b)
    await react(c, 'laugh')
    expect((await likeAlert()).reaction).toBe('mixed')
  })

  it('shows a replaced reaction in the next list with no new alert and the group where it was', async () => {
    await react(b)
    const before = await likeAlert()
    await as(a)('POST', DATA_ROUTES.notificationRead(before.id))
    await react(b, 'celebrate')
    const rows = (await list(a)).data.filter((n) => n.type === 'like')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: before.id, reaction: 'celebrate', updatedAt: before.updatedAt })
    expect(rows[0]!.readAt).not.toBeNull()
    expect(await unread(a)).toBe(0)
  })

  it('takes the value of the remaining actors when one of them un-reacted', async () => {
    await react(b, 'fire')
    await react(c, 'wow')
    expect((await likeAlert()).reaction).toBe('mixed')
    await as(c)('DELETE', DATA_ROUTES.postLike(postId))
    expect(await likeAlert()).toMatchObject({ reaction: 'fire', actorIds: [b.id] })
  })

  it('reads only the actors of its own post', async () => {
    const other = (await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'second' })).data.id
    await react(b, 'fire')
    await as(b)('PUT', DATA_ROUTES.postLike(other), { reaction: 'wow' })
    const rows = (await list(a)).data.filter((n) => n.type === 'like')
    expect(rows.map((n) => [n.postId, n.reaction]).sort()).toEqual([[other, 'wow'], [postId, 'fire']].sort())
  })
})
