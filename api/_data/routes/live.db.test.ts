// Live events of posts, comments, likes, alerts and friend requests (PLAN RC.10, RC-spec §7): every write publishes through an
// `Outbox` AFTER its commit. A recording publisher shows exactly what each request sent; one test runs a real hub.
import { eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_ROUTES, type LikeResult, type UnreadCount } from '../../../shared/data-api.ts'
import type { Comment, FriendRequest, Post } from '../../../shared/domain/types.ts'
import type { ServerEvent } from '../../../shared/realtime/events.ts'
import { alertPrefs, comments, notifications, posts, user } from '../../_db/schema.ts'
import { createHub, type Hub, type HubLoaders, type SocketLike } from '../../_realtime/hub.ts'
import { recordingPublisher, type PublisherCall } from '../../_realtime/publisher.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { befriend, makeUser } from '../../_test/factories.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
type TestHub = ReturnType<typeof recordingPublisher> & Pick<Hub, 'onlineFriends' | 'isMember'>
const makeRecorder = (): TestHub => Object.assign(recordingPublisher(), { onlineFriends: async () => [] as string[], isMember: async () => true })

let handle: Handle
let app: TestApp
let a: Person, b: Person, c: Person, d: Person
let as: (p: Person) => ReturnType<typeof client>
let rec: TestHub
let current: () => TestHub | Hub

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db, { hub: () => current() })
  ;[a, b, c, d] = (await signUpCast(app, ['Ann Owner', 'Bob Two', 'Cat Three', 'Dan Four'])) as [Person, Person, Person, Person]
  as = (p) => client(app, p.cookie)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  await clearContent(handle.db)
  rec = makeRecorder()
  current = () => rec
})

const db = () => handle.db
const tok = (p: Person) => `<@${p.id}>`
const mkPost = async (author: Person, caption = 'hello'): Promise<string> => (await as(author)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption })).data.id
/** What the NEXT request publishes: the recorder is emptied first. */
const quiet = () => {
  rec.calls.length = 0
  rec.events.length = 0
}
const published = () => rec.calls.filter((x): x is Extract<PublisherCall, { op: 'publish' }> => x.op === 'publish')
const alertsTo = (p: Person) => published().filter((x) => x.event.t === 'alert.changed' && x.recipientId === p.id).map((x) => (x.event as { unread: number }).unread)
const ofType = (t: ServerEvent['t']) => rec.events.filter((e) => e.t === t)
const unreadOf = async (p: Person) => (await as(p)<UnreadCount>('GET', DATA_ROUTES.unreadCount())).data.count

describe('likes', () => {
  it('a like by B sends one post.counts to everyone and one alert.changed { unread: 1 } to the author only', async () => {
    const postId = await mkPost(a)
    quiet()
    const res = await as(b)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))
    expect(res.status).toBe(200)
    expect(rec.events).toEqual([
      { t: 'post.counts', postId, likeCount: 1, commentCount: 0, actorId: b.id },
      { t: 'alert.changed', unread: 1 },
    ])
    expect(published().map((x) => x.recipientId)).toEqual([undefined, a.id])
  })

  it('a second person liking sends alert.changed again (the group changed) with the same unread', async () => {
    const postId = await mkPost(a)
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    quiet()
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    expect(ofType('post.counts')).toEqual([{ t: 'post.counts', postId, likeCount: 2, commentCount: 0, actorId: c.id }])
    expect(alertsTo(a)).toEqual([1])
  })

  it('a like of your own post sends post.counts and no alert.changed', async () => {
    const postId = await mkPost(a)
    quiet()
    await as(a)('PUT', DATA_ROUTES.postLike(postId))
    expect(rec.events).toEqual([{ t: 'post.counts', postId, likeCount: 1, commentCount: 0, actorId: a.id }])
  })

  it('a like when the author turned like alerts off sends post.counts only', async () => {
    const postId = await mkPost(a)
    await db().update(alertPrefs).set({ like: false }).where(eq(alertPrefs.userId, a.id))
    quiet()
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    expect(rec.events.map((e) => e.t)).toEqual(['post.counts'])
  })

  it('a second like by the same person publishes nothing', async () => {
    const postId = await mkPost(a)
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    quiet()
    const again = await as(b)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))
    expect(again.data).toEqual({ liked: true, likeCount: 1, reaction: 'like' })
    expect(rec.calls).toEqual([])
  })

  it('an unlike sends post.counts and alert.changed { unread: 0 } to the author; an unlike with no like sends nothing', async () => {
    const postId = await mkPost(a)
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    quiet()
    await as(b)('DELETE', DATA_ROUTES.postLike(postId))
    expect(rec.events).toEqual([
      { t: 'post.counts', postId, likeCount: 0, commentCount: 0, actorId: b.id },
      { t: 'alert.changed', unread: 0 },
    ])
    expect(alertsTo(a)).toEqual([0])
    quiet()
    await as(b)('DELETE', DATA_ROUTES.postLike(postId))
    expect(rec.calls).toEqual([])
  })

  it('the unread count follows what the author has not read', async () => {
    const postId = await mkPost(a)
    const other = await mkPost(a, 'second')
    await as(b)('PUT', DATA_ROUTES.postLike(other))
    quiet()
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    expect(alertsTo(a)).toEqual([2])
  })
})

describe('comments', () => {
  const add = (who: Person, postId: string, body: string) => as(who)<Comment>('POST', DATA_ROUTES.postComments(postId), { body })

  it('a comment sends comment.changed and post.counts to everyone and alert.changed { unread: 1 } to the author', async () => {
    const postId = await mkPost(a)
    quiet()
    const res = await add(b, postId, 'nice')
    expect(res.status).toBe(201)
    expect(rec.events).toEqual([
      { t: 'comment.changed', postId, actorId: b.id },
      { t: 'post.counts', postId, likeCount: 0, commentCount: 1, actorId: b.id },
      { t: 'alert.changed', unread: 1 },
    ])
    expect(alertsTo(a)).toEqual([1])
  })

  it('a comment by the author alerts nobody', async () => {
    const postId = await mkPost(a)
    quiet()
    await add(a, postId, 'mine')
    expect(rec.events.map((e) => e.t)).toEqual(['comment.changed', 'post.counts'])
  })

  it('a mention sends one alert.changed to the mentioned person; the author who is mentioned gets one, not two', async () => {
    const postId = await mkPost(a)
    quiet()
    await add(b, postId, `hi ${tok(c)} and ${tok(a)}`)
    expect(alertsTo(c)).toEqual([1])
    expect(alertsTo(a)).toEqual([1])
    expect(ofType('alert.changed')).toHaveLength(2)
  })

  it('an edit sends comment.changed and post.counts; an edit that changes nothing sends nothing', async () => {
    const postId = await mkPost(a)
    const comment = (await add(b, postId, 'first')).data
    quiet()
    const edited = await as(b)<Comment>('PATCH', DATA_ROUTES.comment(comment.id), { body: 'second' })
    expect(edited.status).toBe(200)
    expect(rec.events).toEqual([
      { t: 'comment.changed', postId, actorId: b.id },
      { t: 'post.counts', postId, likeCount: 0, commentCount: 1, actorId: b.id },
    ])
    quiet()
    await as(b)('PATCH', DATA_ROUTES.comment(comment.id), { body: 'second' })
    expect(rec.calls).toEqual([])
  })

  it('an edit that adds a mention sends alert.changed to that person, and one that removes it sends their new count', async () => {
    const postId = await mkPost(a)
    const comment = (await add(b, postId, 'plain')).data
    quiet()
    await as(b)('PATCH', DATA_ROUTES.comment(comment.id), { body: `now ${tok(c)}` })
    expect(alertsTo(c)).toEqual([1])
    quiet()
    await as(b)('PATCH', DATA_ROUTES.comment(comment.id), { body: 'plain again' })
    expect(alertsTo(c)).toEqual([0])
  })

  it('a delete sends comment.changed, post.counts and the post author their lower unread count', async () => {
    const postId = await mkPost(a)
    const comment = (await add(b, postId, 'oops')).data
    quiet()
    const res = await as(b)('DELETE', DATA_ROUTES.comment(comment.id))
    expect(res.status).toBe(204)
    expect(rec.events).toEqual([
      { t: 'comment.changed', postId, actorId: b.id },
      { t: 'post.counts', postId, likeCount: 0, commentCount: 0, actorId: b.id },
      { t: 'alert.changed', unread: 0 },
    ])
    expect(alertsTo(a)).toEqual([0])
  })

  it('deleting a comment that mentioned someone sends that person their new count', async () => {
    const postId = await mkPost(a)
    const comment = (await add(b, postId, `hey ${tok(c)}`)).data
    quiet()
    await as(b)('DELETE', DATA_ROUTES.comment(comment.id))
    expect(alertsTo(c)).toEqual([0])
  })

  it('an admin deleting somebody else comment names the admin as actor', async () => {
    const postId = await mkPost(b)
    const comment = (await add(c, postId, 'rude')).data
    quiet()
    await as(a)('DELETE', DATA_ROUTES.comment(comment.id))
    expect(ofType('comment.changed')).toEqual([{ t: 'comment.changed', postId, actorId: a.id }])
  })

  it('a refused comment publishes nothing (unknown post, forbidden edit, forbidden delete)', async () => {
    const postId = await mkPost(a)
    const comment = (await add(b, postId, 'mine')).data
    quiet()
    expect((await add(b, 'nope', 'x')).status).toBe(404)
    expect((await as(c)('PATCH', DATA_ROUTES.comment(comment.id), { body: 'hijack' })).status).toBe(403)
    expect((await as(c)('DELETE', DATA_ROUTES.comment(comment.id))).status).toBe(403)
    expect(rec.calls).toEqual([])
  })
})

describe('posts', () => {
  it('a post by A sends feed.posted { authorId: A } (the hub leaves out the author) and no other event', async () => {
    quiet()
    const id = await mkPost(a)
    expect(id).toBeTruthy()
    expect(rec.events).toEqual([{ t: 'feed.posted', authorId: a.id }])
  })

  it('friends with friend-post alerts on get alert.changed { unread: 1 }; a friend with it off and a stranger get none', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    await db().update(alertPrefs).set({ friendPost: false }).where(eq(alertPrefs.userId, c.id))
    quiet()
    await mkPost(a)
    expect(rec.events.filter((e) => e.t === 'feed.posted')).toHaveLength(1)
    expect(alertsTo(b)).toEqual([1])
    expect(alertsTo(c)).toEqual([])
    expect(alertsTo(d)).toEqual([])
    expect(alertsTo(a)).toEqual([])
  })

  it('a friend who is also mentioned gets one alert.changed with both alerts counted', async () => {
    await befriend(db(), a.id, b.id)
    quiet()
    await mkPost(a, `look ${tok(b)}`)
    expect(alertsTo(b)).toEqual([2])
    expect(ofType('alert.changed')).toHaveLength(1)
  })

  it('a refused post publishes nothing (rate limit)', async () => {
    for (let i = 0; i < 10; i++) await mkPost(a, `p${i}`)
    quiet()
    const res = await as(a)('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'eleventh' })
    expect(res.status).toBe(429)
    expect(rec.calls).toEqual([])
  })

  it('an edit that adds a mention alerts that person; one that removes it sends their lower count', async () => {
    const id = await mkPost(a)
    quiet()
    await as(a)('PATCH', DATA_ROUTES.post(id), { caption: `hey ${tok(c)}` })
    expect(alertsTo(c)).toEqual([1])
    expect(ofType('feed.posted')).toEqual([])
    quiet()
    await as(a)('PATCH', DATA_ROUTES.post(id), { caption: 'hey' })
    expect(alertsTo(c)).toEqual([0])
  })

  it('deleting a post sends everyone who had an alert about it their lower count', async () => {
    const id = await mkPost(a, `yo ${tok(d)}`)
    await as(b)('PUT', DATA_ROUTES.postLike(id))
    await as(c)('POST', DATA_ROUTES.postComments(id), { body: 'hi' })
    quiet()
    await as(a)('DELETE', DATA_ROUTES.post(id))
    expect(alertsTo(a)).toEqual([0])
    expect(alertsTo(d)).toEqual([0])
    expect(await unreadOf(a)).toBe(0)
  })
})

describe('alerts', () => {
  const firstAlert = async (p: Person) => (await db().select().from(notifications).where(eq(notifications.recipientId, p.id)))[0]!

  it('mark-read sends alert.changed with the new unread count to the reader only; a second mark sends nothing', async () => {
    const one = await mkPost(a, 'one')
    const two = await mkPost(a, 'two')
    await as(b)('PUT', DATA_ROUTES.postLike(one))
    await as(b)('PUT', DATA_ROUTES.postLike(two))
    expect(await unreadOf(a)).toBe(2)
    quiet()
    const id = (await firstAlert(a)).id
    expect((await as(a)('POST', DATA_ROUTES.notificationRead(id))).status).toBe(204)
    expect(published()).toEqual([{ op: 'publish', event: { t: 'alert.changed', unread: 1 }, recipientId: a.id }])
    quiet()
    await as(a)('POST', DATA_ROUTES.notificationRead(id))
    expect(rec.calls).toEqual([])
  })

  it('read-all sends alert.changed { unread: 0 }; with nothing unread it sends nothing', async () => {
    const one = await mkPost(a, 'one')
    await as(b)('PUT', DATA_ROUTES.postLike(one))
    await as(c)('POST', DATA_ROUTES.postComments(one), { body: 'x' })
    quiet()
    await as(a)('POST', DATA_ROUTES.notificationsReadAll())
    expect(published()).toEqual([{ op: 'publish', event: { t: 'alert.changed', unread: 0 }, recipientId: a.id }])
    quiet()
    await as(a)('POST', DATA_ROUTES.notificationsReadAll())
    expect(rec.calls).toEqual([])
  })

  it("somebody else's alert is not_found and publishes nothing", async () => {
    const one = await mkPost(a)
    await as(b)('PUT', DATA_ROUTES.postLike(one))
    const id = (await firstAlert(a)).id
    quiet()
    expect((await as(c)('POST', DATA_ROUTES.notificationRead(id))).status).toBe(404)
    expect(rec.calls).toEqual([])
  })

  it('after a read, a new like starts a new group and sends unread 1', async () => {
    const one = await mkPost(a)
    await as(b)('PUT', DATA_ROUTES.postLike(one))
    await as(a)('POST', DATA_ROUTES.notificationsReadAll())
    quiet()
    await as(c)('PUT', DATA_ROUTES.postLike(one))
    expect(alertsTo(a)).toEqual([1])
  })
})

describe('friend requests', () => {
  const request = (from: Person, to: Person) => as(from)<FriendRequest>('POST', DATA_ROUTES.friendRequests(), { toId: to.id })

  it('a request sends alert.changed { unread: 1 } to the person asked; sending again sends nothing', async () => {
    quiet()
    const sent = await request(a, b)
    expect(sent.status).toBe(200)
    expect(published()).toEqual([{ op: 'publish', event: { t: 'alert.changed', unread: 1 }, recipientId: b.id }])
    quiet()
    await request(a, b)
    expect(rec.calls).toEqual([])
  })

  it('cancelling sends the person asked their lower count', async () => {
    await request(a, b)
    quiet()
    await as(a)('DELETE', DATA_ROUTES.friendRequestTo(b.id))
    expect(alertsTo(b)).toEqual([0])
    quiet()
    await as(a)('DELETE', DATA_ROUTES.friendRequestTo(b.id))
    expect(rec.calls).toEqual([])
  })

  it('declining sends the decliner their lower count', async () => {
    const sent = (await request(a, b)).data
    quiet()
    await as(b)('POST', DATA_ROUTES.friendRequestDecline(sent.id))
    expect(alertsTo(b)).toEqual([0])
  })

  it('accepting sends the sender alert.changed { unread: 1 } after the invalidations, still with the invalidations', async () => {
    const sent = (await request(a, b)).data
    quiet()
    await as(b)('POST', DATA_ROUTES.friendRequestAccept(sent.id))
    expect(alertsTo(a)).toEqual([1])
    const ops = rec.calls.map((x) => x.op)
    expect(ops.indexOf('invalidateUser')).toBeLessThan(ops.indexOf('publish'))
    expect(ops.at(-1)).toBe('publish')
  })

  it('crossed requests accept at once and alert the first sender', async () => {
    await request(a, b)
    quiet()
    await request(b, a)
    expect(alertsTo(a)).toEqual([1])
  })
})

describe('unread counts', () => {
  /** The grouped count queries the pool ran (the one `flush` makes), not the ones inside a transaction. */
  const countQueries = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.filter(([q]) => /count\(\*\)/.test(String((q as { text?: string })?.text ?? q)) && /from "notifications"/.test(String((q as { text?: string })?.text ?? q)))

  it('a post by someone with 5 friends reads all the unread counts in one query', async () => {
    const friends = await Promise.all([1, 2, 3, 4, 5].map((n) => makeUser(db(), { displayName: `Friend ${n}` })))
    for (const f of friends) await befriend(db(), a.id, f.id)
    const spy = vi.spyOn(db().$client, 'query')
    try {
      quiet()
      await mkPost(a)
      expect(countQueries(spy)).toHaveLength(1)
      expect(alertsTo({ id: friends[0]!.id } as Person)).toEqual([1])
      expect(ofType('alert.changed')).toHaveLength(5)
    } finally {
      spy.mockRestore()
      await db().delete(user).where(inArray(user.id, friends.map((f) => f.id)))
    }
  })

  it('reads no count at all when there is no hub', async () => {
    const quietApp = createTestApp(db(), {})
    const spy = vi.spyOn(db().$client, 'query')
    try {
      const res = await client(quietApp, b.cookie)('PUT', DATA_ROUTES.postLike(await mkPost(a)))
      expect(res.status).toBe(200)
      expect(countQueries(spy)).toHaveLength(0)
    } finally {
      spy.mockRestore()
    }
  })
})

describe('comment locks', () => {
  it('an edit and a delete of one comment, at once, never deadlock', async () => {
    const postId = await mkPost(a)
    for (let i = 0; i < 6; i++) {
      const comment = (await as(b)<Comment>('POST', DATA_ROUTES.postComments(postId), { body: `c${i}` })).data
      const [edit, del] = await Promise.all([
        as(b)('PATCH', DATA_ROUTES.comment(comment.id), { body: `edited ${i} ${tok(c)}` }),
        as(b)('DELETE', DATA_ROUTES.comment(comment.id)),
      ])
      expect([200, 404]).toContain(edit.status)
      expect([204, 404]).toContain(del.status)
    }
    // Whatever order they ran in, c holds no alert of a comment that is gone, and the counters equal the rows.
    expect(await unreadOf(c)).toBe(0)
    const row = (await db().select().from(posts).where(eq(posts.id, postId)))[0]!
    expect(row.commentCount).toBe((await db().select().from(comments).where(eq(comments.postId, postId))).length)
  })

  it('a delete counts the mention alert an edit made just before it', async () => {
    const postId = await mkPost(a)
    const comment = (await as(b)<Comment>('POST', DATA_ROUTES.postComments(postId), { body: 'plain' })).data
    await as(b)('PATCH', DATA_ROUTES.comment(comment.id), { body: `hey ${tok(c)}` })
    quiet()
    await as(b)('DELETE', DATA_ROUTES.comment(comment.id))
    expect(alertsTo(c)).toEqual([0])
  })
})

describe('reactions (UX-spec §9.3)', () => {
  it('a new reaction sends post.counts with reactions, and alert.changed to the author', async () => {
    const postId = await mkPost(a)
    quiet()
    await as(b)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' })
    expect(rec.events).toEqual([
      { t: 'post.counts', postId, likeCount: 1, commentCount: 0, actorId: b.id, reactions: ['fire'] },
      { t: 'alert.changed', unread: 1 },
    ])
  })

  it('a replace sends one post.counts with the new reactions and no alert.changed', async () => {
    const postId = await mkPost(a)
    await as(b)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'laugh' })
    quiet()
    await as(b)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' })
    expect(rec.events).toEqual([{ t: 'post.counts', postId, likeCount: 1, commentCount: 0, actorId: b.id, reactions: ['fire'] }])
    expect(alertsTo(a)).toEqual([])
  })

  it('a replace back to like leaves reactions out (never an empty list); the same reaction twice publishes nothing', async () => {
    const postId = await mkPost(a)
    await as(b)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' })
    quiet()
    await as(b)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' })
    expect(rec.calls).toEqual([])
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    expect(rec.events).toEqual([{ t: 'post.counts', postId, likeCount: 1, commentCount: 0, actorId: b.id }])
    expect('reactions' in rec.events[0]!).toBe(false)
  })

  it('a comment event and an unlike event carry the post reactions too, so a client never clears them by mistake', async () => {
    const postId = await mkPost(a)
    await as(b)('PUT', DATA_ROUTES.postLike(postId), { reaction: 'wow' })
    await as(c)('PUT', DATA_ROUTES.postLike(postId))
    quiet()
    await as(d)('POST', DATA_ROUTES.postComments(postId), { body: 'nice' })
    expect(ofType('post.counts')).toEqual([{ t: 'post.counts', postId, likeCount: 2, commentCount: 1, actorId: d.id, reactions: ['like', 'wow'] }])
    quiet()
    await as(c)('DELETE', DATA_ROUTES.postLike(postId))
    expect(ofType('post.counts')).toEqual([{ t: 'post.counts', postId, likeCount: 1, commentCount: 1, actorId: c.id, reactions: ['wow'] }])
  })

  it('a throwing publisher still answers 200 for a reaction', async () => {
    const postId = await mkPost(a)
    current = () => ({
      publish() {
        throw new Error('hub down')
      },
      invalidateUser() {
        throw new Error('hub down')
      },
      onlineFriends: async () => [],
      isMember: async () => true,
    }) as unknown as TestHub
    const res = await as(b)<LikeResult>('PUT', DATA_ROUTES.postLike(postId), { reaction: 'fire' })
    expect(res).toMatchObject({ status: 200, data: { liked: true, likeCount: 1, reaction: 'fire' } })
  })
})

describe('publish only after the commit', () => {
  // A trigger that fails the alert insert of one person makes the request fail AFTER the like or comment rows were written.
  const failAlertsOf = async (p: Person) => {
    await db().execute(sql.raw(`create or replace function pp_fail() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$`))
    await db().execute(sql.raw(`create trigger pp_fail before insert on notifications for each row when (new.recipient_id = '${p.id}') execute function pp_fail()`))
  }
  const stopFailing = async () => {
    await db().execute(sql.raw('drop trigger if exists pp_fail on notifications'))
  }

  it('a like that rolls back publishes nothing and leaves no like', async () => {
    const postId = await mkPost(a)
    await failAlertsOf(a)
    try {
      quiet()
      const res = await as(b)('PUT', DATA_ROUTES.postLike(postId))
      expect(res.status).toBeGreaterThanOrEqual(500)
      expect(rec.calls).toEqual([])
      expect((await db().select().from(posts).where(eq(posts.id, postId)))[0]!.likeCount).toBe(0)
    } finally {
      await stopFailing()
    }
  })

  it('a comment that rolls back publishes nothing and leaves no comment', async () => {
    const postId = await mkPost(a)
    await failAlertsOf(a)
    try {
      quiet()
      const res = await as(b)('POST', DATA_ROUTES.postComments(postId), { body: 'will fail' })
      expect(res.status).toBeGreaterThanOrEqual(500)
      expect(rec.calls).toEqual([])
      expect(await db().select().from(comments).where(eq(comments.postId, postId))).toEqual([])
    } finally {
      await stopFailing()
    }
  })

  it('a post that rolls back publishes nothing', async () => {
    await befriend(db(), a.id, b.id)
    await failAlertsOf(b)
    try {
      quiet()
      const res = await as(a)('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'will fail' })
      expect(res.status).toBeGreaterThanOrEqual(500)
      expect(rec.calls).toEqual([])
    } finally {
      await stopFailing()
    }
  })

  it('a friend request that rolls back publishes nothing', async () => {
    await failAlertsOf(b)
    try {
      quiet()
      const res = await as(a)('POST', DATA_ROUTES.friendRequests(), { toId: b.id })
      expect(res.status).toBeGreaterThanOrEqual(500)
      expect(rec.calls).toEqual([])
    } finally {
      await stopFailing()
    }
  })

  it('the events leave only after the data is committed: a reader inside publish sees the new count', async () => {
    const postId = await mkPost(a)
    let seen: Promise<number> | undefined
    const spying = makeRecorder()
    const publish = spying.publish.bind(spying)
    spying.publish = (e, r) => {
      publish(e, r)
      if (e.t === 'post.counts') seen = db().select().from(posts).where(eq(posts.id, postId)).then((rows) => rows[0]!.likeCount)
    }
    current = () => spying
    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    expect(await seen).toBe(1)
  })

  it('a publisher that throws never changes the answer or the stored data', async () => {
    const postId = await mkPost(a)
    const boom: TestHub = {
      ...makeRecorder(),
      publish() {
        throw new Error('hub down')
      },
      invalidateUser() {
        throw new Error('hub down')
      },
    }
    current = () => boom
    const liked = await as(b)<LikeResult>('PUT', DATA_ROUTES.postLike(postId))
    expect(liked).toMatchObject({ status: 200, data: { liked: true, likeCount: 1, reaction: 'like' } })
    const commented = await as(b)('POST', DATA_ROUTES.postComments(postId), { body: 'still saved' })
    expect(commented.status).toBe(201)
    expect((await as(c)('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'p' })).status).toBe(201)
    expect((await as(a)('POST', DATA_ROUTES.notificationsReadAll())).status).toBe(204)
    expect((await request(b, c)).status).toBe(200)
    expect(await db().select().from(comments).where(eq(comments.postId, postId))).toHaveLength(1)
  })

  const request = (from: Person, to: Person) => as(from)<FriendRequest>('POST', DATA_ROUTES.friendRequests(), { toId: to.id })
})

describe('with a real hub', () => {
  function fakeSocket(): SocketLike & { got(): ServerEvent[]; clear(): void } {
    const sent: string[] = []
    return { send: (s) => void sent.push(s), close: () => {}, got: () => sent.map((s) => JSON.parse(s) as ServerEvent), clear: () => void (sent.length = 0) }
  }
  const loaders: HubLoaders = { members: () => [], friends: () => [], showsOnline: () => false, blocked: () => false }

  it('everyone but the author hears feed.posted; everyone hears counts; only the author hears the alert', async () => {
    const hub = createHub(loaders)
    current = () => hub
    const socks = new Map<string, ReturnType<typeof fakeSocket>>()
    for (const p of [a, b, c]) {
      const s = fakeSocket()
      socks.set(p.id, s)
      hub.add(p.id, `s-${p.id}`, s, new Date(Date.now() + 86_400_000))
    }
    await hub.idle()
    for (const s of socks.values()) s.clear()

    const postId = await mkPost(a)
    await hub.idle()
    expect(socks.get(a.id)!.got().map((e) => e.t)).toEqual([])
    expect(socks.get(b.id)!.got()).toEqual([{ t: 'feed.posted', authorId: a.id }])
    expect(socks.get(c.id)!.got()).toEqual([{ t: 'feed.posted', authorId: a.id }])
    for (const s of socks.values()) s.clear()

    await as(b)('PUT', DATA_ROUTES.postLike(postId))
    await hub.idle()
    const counts: ServerEvent = { t: 'post.counts', postId, likeCount: 1, commentCount: 0, actorId: b.id }
    expect(socks.get(a.id)!.got()).toEqual([counts, { t: 'alert.changed', unread: 1 }])
    expect(socks.get(b.id)!.got()).toEqual([counts])
    expect(socks.get(c.id)!.got()).toEqual([counts])
    hub.closeAll()
  })
})
