import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DATA_ROUTES } from '../../../shared/data-api.ts'
import type { Comment, Post } from '../../../shared/domain/types.ts'
import { alertPrefs, comments, notifications, posts } from '../../_db/schema.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let admin: Person, a: Person, b: Person, c: Person, d: Person
let as: (p: Person) => ReturnType<typeof client>
let postId: string

beforeAll(async () => {
  handle = await createTestDb()
  app = createTestApp(handle.db)
  ;[admin, a, b, c, d] = (await signUpCast(app, ['Owner Admin', 'Ava Author', 'Ben Reader', 'Cy Reader', 'Dee Reader'])) as [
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
  await clearContent(handle.db)
  postId = (await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'talk to me' })).data.id
})

const db = () => handle.db
const say = (p: Person, body: string, on = postId) => as(p)<Comment>('POST', DATA_ROUTES.postComments(on), { body })
const countOf = async () => (await db().select().from(posts).where(eq(posts.id, postId)))[0]!.commentCount
const rows = () => db().select().from(comments).where(eq(comments.postId, postId))
const commentAlerts = (recipientId: string) =>
  db()
    .select()
    .from(notifications)
    .where(and(eq(notifications.recipientId, recipientId), eq(notifications.type, 'comment'), eq(notifications.postId, postId)))

describe('POST /posts/:id/comments', () => {
  it('adds a comment (201), trims it, counts it and alerts the post author with a grouped alert', async () => {
    const first = await say(b, '  Nice one  ')
    expect(first.status).toBe(201)
    expect(first.data).toMatchObject({ postId, authorId: b.id, body: 'Nice one' })
    expect(first.data).not.toHaveProperty('editedAt')
    expect(await countOf()).toBe(1)
    expect((await commentAlerts(a.id))[0]).toMatchObject({ actorIds: [b.id], groupKey: `comment:${postId}`, readAt: null })

    await say(c, 'Me too')
    await say(b, 'And again') // B again: still one group, B moves to the front, no duplicate
    expect(await countOf()).toBe(3)
    const groups = await commentAlerts(a.id)
    expect(groups).toHaveLength(1)
    expect(groups[0]!.actorIds).toEqual([b.id, c.id])
  })

  it('creates no alert for the author commenting on their own post, or when comment alerts are off', async () => {
    await say(a, 'my own')
    expect(await commentAlerts(a.id)).toHaveLength(0)
    expect(await countOf()).toBe(1)
    await db().update(alertPrefs).set({ comment: false }).where(eq(alertPrefs.userId, a.id))
    await say(b, 'quiet')
    expect(await commentAlerts(a.id)).toHaveLength(0)
    expect(await countOf()).toBe(2)
  })

  it('refuses a 2,001-character comment, an empty or blank one, extra fields and a non-string; accepts 2,000 code points', async () => {
    for (const body of ['x'.repeat(2001), '😀'.repeat(2001), '', '   ']) {
      const res = await say(b, body)
      expect(res.status, body.slice(0, 5)).toBe(400)
      expect(res.error?.code).toBe('invalid_input')
    }
    for (const bad of [{ body: 'x', authorId: c.id }, { body: 5 }, {}, { text: 'x' }]) {
      expect((await as(b)('POST', DATA_ROUTES.postComments(postId), bad)).status).toBe(400)
    }
    expect(await rows()).toHaveLength(0)
    expect((await say(b, 'x'.repeat(2000))).status).toBe(201)
    expect((await say(b, '😀'.repeat(2000))).status).toBe(201)
  })

  it('is 404 for an unknown post, and the author of the comment is the session person', async () => {
    expect((await say(b, 'hi', 'nope')).status).toBe(404)
    expect((await say(b, 'hi')).data.authorId).toBe(b.id)
  })

  it('the 31st comment within 10 minutes is 429 and not stored; the limit is per person', async () => {
    for (let i = 0; i < 30; i++) expect((await say(b, `c${i}`)).status, `comment ${i + 1}`).toBe(201)
    const res = await say(b, 'too many')
    expect(res.status).toBe(429)
    expect(res.error?.code).toBe('rate_limited')
    expect(await rows()).toHaveLength(30)
    expect(await countOf()).toBe(30)
    expect((await say(c, 'still fine')).status).toBe(201)
  })

  it('comments older than the window no longer count', async () => {
    const old = new Date(Date.now() - 11 * 60_000)
    await db()
      .insert(comments)
      .values(Array.from({ length: 30 }, (_, i) => ({ id: `old-${i}`, postId, authorId: b.id, body: 'x', createdAt: old })))
    expect((await say(b, 'fresh')).status).toBe(201)
  })

  it('several people commenting at once: comment_count equals the rows and one alert names everyone', async () => {
    const results = await Promise.all([b, c, d, admin].map((p) => say(p, `from ${p.name}`)))
    expect(results.every((r) => r.status === 201)).toBe(true)
    expect(await countOf()).toBe(4)
    expect(await rows()).toHaveLength(4)
    const groups = await commentAlerts(a.id)
    expect(groups).toHaveLength(1)
    expect([...groups[0]!.actorIds].sort()).toEqual([b.id, c.id, d.id, admin.id].sort())
  })

  it('one person submitting many comments at once keeps the count right (Review focus 5)', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => say(b, `burst ${i}`)))
    expect(results.every((r) => r.status === 201)).toBe(true)
    expect(await countOf()).toBe(8)
    expect((await commentAlerts(a.id))[0]!.actorIds).toEqual([b.id])
  })
})

describe('GET /posts/:id/comments', () => {
  it('lists oldest first; latest=2 returns the two newest, still oldest first; 404 for an unknown post; 400 for a bad count', async () => {
    for (const text of ['one', 'two', 'three', 'four']) await say(b, text)
    const all = await as(c)<Comment[]>('GET', DATA_ROUTES.postComments(postId))
    expect(all.data.map((x) => x.body)).toEqual(['one', 'two', 'three', 'four'])
    const latest = await as(c)<Comment[]>('GET', DATA_ROUTES.postComments(postId, 2))
    expect(latest.data.map((x) => x.body)).toEqual(['three', 'four'])
    expect((await as(c)('GET', DATA_ROUTES.postComments('nope'))).status).toBe(404)
    for (const q of ['latest=0', 'latest=-1', 'latest=x', 'latest=51', 'since=1']) {
      expect((await as(c)('GET', `${DATA_ROUTES.postComments(postId)}?${q}`)).status, q).toBe(400)
    }
    expect((await as(c)<Comment[]>('GET', DATA_ROUTES.postComments(postId, 50))).data).toHaveLength(4)
  })
})

describe('GET /posts/:id/comments row cap', () => {
  it('returns at most 500 comments without latest: the newest ones, still oldest first', async () => {
    const start = Date.now() - 3_600_000
    await db()
      .insert(comments)
      .values(Array.from({ length: 502 }, (_, i) => ({ id: `cap-${i}`, postId, authorId: b.id, body: `n${i}`, createdAt: new Date(start + i * 1000) })))
    const res = await as(c)<Comment[]>('GET', DATA_ROUTES.postComments(postId))
    expect(res.data).toHaveLength(500)
    expect(res.data[0]!.body).toBe('n2')
    expect(res.data[499]!.body).toBe('n501')
  })
})

describe('PATCH /comments/:id', () => {
  it('lets the author edit, trims, and sets editedAt', async () => {
    const made = await say(b, 'first')
    const res = await as(b)<Comment>('PATCH', DATA_ROUTES.comment(made.data.id), { body: ' second ' })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ id: made.data.id, body: 'second' })
    expect(res.data.editedAt).toEqual(expect.any(String))
    expect((await as(b)('PATCH', DATA_ROUTES.comment(made.data.id), { body: 'x'.repeat(2001) })).status).toBe(400)
    expect((await as(b)('PATCH', DATA_ROUTES.comment('nope'), { body: 'x' })).status).toBe(404)
    expect((await rows())[0]!.body).toBe('second')
  })

  it('does not set editedAt when the trimmed body is unchanged', async () => {
    const made = await say(b, 'same')
    const res = await as(b)<Comment>('PATCH', DATA_ROUTES.comment(made.data.id), { body: '  same \n' })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ id: made.data.id, body: 'same' })
    expect(res.data).not.toHaveProperty('editedAt')
    expect((await rows())[0]!.editedAt).toBeNull()
    expect((await as(c)('PATCH', DATA_ROUTES.comment(made.data.id), { body: 'same' })).status).toBe(403)
  })

  it('is 403 for a non-author, for the post author and for an admin, and the body is unchanged (Review focus 9)', async () => {
    const made = await say(b, 'original')
    for (const who of [c, a, admin]) {
      const res = await as(who)('PATCH', DATA_ROUTES.comment(made.data.id), { body: 'hijacked' })
      expect(res.status, who.name).toBe(403)
      expect(res.error?.code).toBe('forbidden')
    }
    expect((await rows())[0]).toMatchObject({ body: 'original', editedAt: null })
  })
})

describe('DELETE /comments/:id', () => {
  it('is 403 for a member who is not the author, and nothing changes (Review focus 9)', async () => {
    const made = await say(b, 'mine')
    for (const who of [c, a]) expect((await as(who)('DELETE', DATA_ROUTES.comment(made.data.id))).status, who.name).toBe(403)
    expect(await rows()).toHaveLength(1)
    expect(await countOf()).toBe(1)
    expect(await commentAlerts(a.id)).toHaveLength(1)
  })

  it('lets the author delete (204): count drops; the alert goes when it was their only comment', async () => {
    const one = await say(b, 'one')
    const two = await say(b, 'two')
    await say(c, 'other')
    expect((await as(b)('DELETE', DATA_ROUTES.comment(one.data.id))).status).toBe(204)
    expect(await countOf()).toBe(2)
    expect((await commentAlerts(a.id))[0]!.actorIds).toEqual([c.id, b.id]) // B still has a comment on the post
    expect((await as(b)('DELETE', DATA_ROUTES.comment(two.data.id))).status).toBe(204)
    expect(await countOf()).toBe(1)
    expect((await commentAlerts(a.id))[0]!.actorIds).toEqual([c.id])
    expect((await as(b)('DELETE', DATA_ROUTES.comment(two.data.id))).status).toBe(404)
    expect(await countOf()).toBe(1)
  })

  it('lets an admin delete another member comment: the count drops and the alert loses that person', async () => {
    const made = await say(b, 'rude')
    expect(await countOf()).toBe(1)
    const res = await as(admin)('DELETE', DATA_ROUTES.comment(made.data.id))
    expect(res.status).toBe(204)
    expect(await countOf()).toBe(0)
    expect(await rows()).toHaveLength(0)
    expect(await commentAlerts(a.id)).toHaveLength(0)
  })

  it('leaves a read alert alone', async () => {
    const made = await say(b, 'seen')
    await db().update(notifications).set({ readAt: new Date() })
    await as(b)('DELETE', DATA_ROUTES.comment(made.data.id))
    const left = await commentAlerts(a.id)
    expect(left).toHaveLength(1)
    expect(left[0]!.actorIds).toEqual([b.id])
  })

  it('two deletes of the same comment at once: one 204, one 404, and the count is right', async () => {
    const keep = await say(c, 'keep')
    const made = await say(b, 'gone')
    expect(keep.status).toBe(201)
    const results = await Promise.all([as(b)('DELETE', DATA_ROUTES.comment(made.data.id)), as(admin)('DELETE', DATA_ROUTES.comment(made.data.id))])
    expect(results.map((r) => r.status).sort()).toEqual([204, 404])
    expect(await countOf()).toBe(1)
  })
})
