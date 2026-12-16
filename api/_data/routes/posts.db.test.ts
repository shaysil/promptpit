import { and, eq, sql } from 'drizzle-orm'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_ROUTES, type FeedPageWire, type PostWire } from '../../../shared/data-api.ts'
import type { Comment, NewPostInput, Post, RepoRef } from '../../../shared/domain/types.ts'
import { encodeCursor, matchesFilter } from '../../../shared/rules/feed.ts'
import { postRow, toPost } from '../../_db/mappers.ts'
import { newId } from '../../../shared/domain/ids.ts'
import { mediaKey } from '../../../shared/rules/media.ts'
import { alertPrefs, comments, likes, media, mentions, notifications, postImages, posts, profiles } from '../../_db/schema.ts'
import { clearContent, client, signUpCast, type Person } from '../../_test/cast.ts'
import { createTestDb } from '../../_test/db.ts'
import { befriend } from '../../_test/factories.ts'
import { GITHUB_API, githubFixture, repoHandler } from '../../_test/github.ts'
import { createTestApp, type TestApp } from '../../_test/request.ts'
import { server as msw } from '../../_test/setup.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let admin: Person, a: Person, b: Person, c: Person, d: Person
let as: (p: Person) => ReturnType<typeof client>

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
})

const db = () => handle.db
const HOUR = 3_600_000

/** A post dated `hoursAgo` hours back (older than the rate window), through the same row builder the server uses. */
async function insertPost(
  authorId: string,
  hoursAgo: number,
  input: NewPostInput = { type: 'text', caption: `post ${hoursAgo}` },
  id?: string,
): Promise<Post> {
  const [row] = await db()
    .insert(posts)
    .values(postRow(authorId, input, new Date(Date.now() - hoursAgo * HOUR), id))
    .returning()
  return toPost(row!)
}

const feed = (p: Person, q: Parameters<typeof DATA_ROUTES.feed>[0] = {}) => as(p)<FeedPageWire>('GET', DATA_ROUTES.feed(q))
const REPO = { owner: 'mdn', name: 'dom-examples', url: 'https://github.com/mdn/dom-examples' }

describe('GET /users/:id/post-counts', () => {
  const counts = (viewer: Person, id: string) => as(viewer)<{ prompts: number; projects: number; posts: number }>('GET', DATA_ROUTES.userPostCounts(id))

  it("counts one person's prompt posts and posts with a repo; a prompt with a repo is both", async () => {
    await insertPost(a.id, 5)
    await insertPost(a.id, 4, { type: 'prompt', prompt: 'one' })
    await insertPost(a.id, 3, { type: 'prompt', prompt: 'two', repo: REPO })
    await insertPost(a.id, 2, { type: 'link', url: REPO.url, repo: REPO })
    await insertPost(a.id, 1, { type: 'link', url: 'https://example.com' })
    await insertPost(b.id, 1, { type: 'prompt', prompt: 'someone else' })
    expect((await counts(b, a.id)).data).toEqual({ prompts: 2, projects: 2, posts: 5 })
  })

  it('is zeros for a person with no posts, and 404 for no such person', async () => {
    expect((await counts(a, d.id)).data).toEqual({ prompts: 0, projects: 0, posts: 0 })
    expect((await counts(a, 'nobody')).status).toBe(404)
  })

  it('counts every kind of post in `posts`, so a text-only author has one and no prompts or projects', async () => {
    await insertPost(a.id, 2, { type: 'text', caption: 'just words' })
    expect((await counts(b, a.id)).data).toEqual({ prompts: 0, projects: 0, posts: 1 })
  })
})

describe('GET /users/:id/posts?filter=', () => {
  const list = (viewer: Person, id: string, q: Parameters<typeof DATA_ROUTES.userPosts>[1] = {}) =>
    as(viewer)<FeedPageWire>('GET', DATA_ROUTES.userPosts(id, q))

  it("projects holds only that person's posts with a repo, newest first, and pages like the whole list", async () => {
    await insertPost(a.id, 5, { type: 'prompt', prompt: 'with repo', repo: REPO })
    await insertPost(a.id, 4)
    await insertPost(a.id, 3, { type: 'link', url: REPO.url, repo: REPO })
    await insertPost(a.id, 2, { type: 'link', url: 'https://example.com' })
    await insertPost(b.id, 1, { type: 'link', url: REPO.url, repo: REPO })
    const all = (await list(b, a.id, { filter: 'projects' })).data!
    expect(all.items.map((p) => p.type)).toEqual(['link', 'prompt'])
    expect(all.items.every((p) => p.authorId === a.id)).toBe(true)
    const first = (await list(b, a.id, { filter: 'projects', limit: 1 })).data!
    expect(first.hasMore).toBe(true)
    const next = (await list(b, a.id, { filter: 'projects', limit: 1, before: first.nextCursor! })).data!
    expect([...first.items, ...next.items].map((p) => p.id)).toEqual(all.items.map((p) => p.id))
    expect((await list(b, a.id)).data!.items).toHaveLength(4)
  })

  it('refuses another filter', async () => {
    expect((await as(a)('GET', `${DATA_ROUTES.userPosts(a.id)}?filter=prompts`)).status).toBe(400)
  })
})

describe('GET /feed', () => {
  it('lists everyone newest first, with the viewer, counts and no email', async () => {
    const old = await insertPost(a.id, 5)
    const mid = await insertPost(b.id, 3)
    const fresh = await insertPost(c.id, 1)
    const res = await feed(d)
    expect(res.status).toBe(200)
    expect(res.data.items.map((p) => p.id)).toEqual([fresh.id, mid.id, old.id])
    expect(res.data).toMatchObject({ hasMore: false, nextCursor: null, likedIds: [], latestComments: {}, latestLiker: {}, authors: {} })
    expect(res.data.items[0]).toMatchObject({ likeCount: 0, commentCount: 0, authorId: c.id })
    expect(res.text).not.toMatch(/"email"|@x\.io/)
  })

  it('pages 25 posts by 10, with no overlap even when a post is created between the calls', async () => {
    const all: string[] = []
    for (let i = 0; i < 25; i++) all.push((await insertPost(a.id, 30 - i)).id) // oldest first
    const newestFirst = [...all].reverse()

    const first = await feed(b, { limit: 10 })
    expect(first.data.items.map((p) => p.id)).toEqual(newestFirst.slice(0, 10))
    expect(first.data.hasMore).toBe(true)
    expect(first.data.nextCursor).toEqual(expect.any(String))

    // Somebody posts now, between the two page loads: it must not shift page 2 (keyset, not offset).
    const posted = await as(c)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'brand new' })
    expect(posted.status).toBe(201)

    const second = await feed(b, { limit: 10, before: first.data.nextCursor! })
    expect(second.data.items.map((p) => p.id)).toEqual(newestFirst.slice(10, 20))
    expect(second.data.hasMore).toBe(true)

    const third = await feed(b, { limit: 10, before: second.data.nextCursor! })
    expect(third.data.items.map((p) => p.id)).toEqual(newestFirst.slice(20))
    expect(third.data).toMatchObject({ hasMore: false, nextCursor: null })

    const seen = [...first.data.items, ...second.data.items, ...third.data.items].map((p) => p.id)
    expect(new Set(seen).size).toBe(25)
    expect(seen).not.toContain(posted.data.id)
    // A fresh load shows it first.
    expect((await feed(b)).data.items[0]!.id).toBe(posted.data.id)
  })

  it('defaults to 10 per page and refuses a limit of 0, 51 or text, and unknown parameters', async () => {
    for (let i = 0; i < 12; i++) await insertPost(a.id, 20 - i)
    expect((await feed(b)).data.items).toHaveLength(10)
    for (const query of ['limit=0', 'limit=51', 'limit=abc', 'limit=-1', 'limit=1.5', 'tab=nobody', 'filter=videos', 'sort=oldest']) {
      const res = await as(b)('GET', `/api/data/feed?${query}`)
      expect(res.status, query).toBe(400)
      expect(res.error?.code).toBe('invalid_input')
    }
  })

  it('pages correctly over posts whose times differ by microseconds (the cursor keeps full precision)', async () => {
    const ids = ['m-1', 'm-2', 'm-3', 'm-4']
    for (const [i, id] of ids.entries()) {
      await insertPost(a.id, 10, { type: 'text', caption: id }, id)
      await db().execute(sql`update posts set created_at = ${`2026-01-01T10:00:00.12345${i}Z`}::timestamptz where id = ${id}`)
    }
    const seen: string[] = []
    let before: string | undefined
    for (let guard = 0; guard < 6; guard++) {
      const res = await feed(b, { limit: 1, ...(before ? { before } : {}) })
      seen.push(...res.data.items.map((p) => p.id))
      if (!res.data.hasMore) break
      before = res.data.nextCursor!
    }
    expect(seen).toEqual(['m-4', 'm-3', 'm-2', 'm-1'])
  })

  it('pages over posts that share one timestamp, ordered by id descending', async () => {
    const same = new Date(Date.now() - 5 * HOUR)
    for (const id of ['s-1', 's-2', 's-3']) await db().insert(posts).values(postRow(a.id, { type: 'text', caption: id }, same, id))
    const first = await feed(b, { limit: 2 })
    expect(first.data.items.map((p) => p.id)).toEqual(['s-3', 's-2'])
    const second = await feed(b, { limit: 2, before: first.data.nextCursor! })
    expect(second.data.items.map((p) => p.id)).toEqual(['s-1'])
  })

  it('answers 400 invalid_input, never 500, for a cursor that is not exactly what encodeCursor makes', async () => {
    await insertPost(a.id, 5)
    const bad = [
      'not a cursor!',
      'AAAA',
      btoa('[1,2]').replaceAll('=', ''),
      encodeCursor({ createdAt: '2026-02-30T00:00:00Z', id: 'x' }), // a day that does not exist (V8 would roll it over; Postgres refuses)
      encodeCursor({ createdAt: 'yesterday', id: 'x' }),
      encodeCursor({ createdAt: '2026-01-01T00:00:00Z', id: "x'; drop table posts; --" }),
      'A'.repeat(301),
    ]
    for (const before of bad) {
      const res = await as(b)('GET', `/api/data/feed?before=${encodeURIComponent(before)}`)
      expect(res.status, before.slice(0, 30)).toBe(400)
      expect(res.error?.code).toBe('invalid_input')
    }
    expect(await db().select().from(posts)).toHaveLength(1)
  })

  it('the friends tab holds friends and own posts, not strangers; the everyone tab holds all', async () => {
    await befriend(db(), a.id, b.id)
    const mine = await insertPost(a.id, 4)
    const friends = await insertPost(b.id, 3)
    const stranger = await insertPost(c.id, 2)
    const friendsTab = (await feed(a, { tab: 'friends' })).data.items.map((p) => p.id)
    expect(friendsTab).toEqual([friends.id, mine.id])
    expect((await feed(a, { tab: 'everyone' })).data.items.map((p) => p.id)).toEqual([stranger.id, friends.id, mine.id])
    // Friendship is stored once (smaller id first) and works from either side.
    expect((await feed(b, { tab: 'friends' })).data.items.map((p) => p.id)).toEqual([friends.id, mine.id])
    expect((await feed(d, { tab: 'friends' })).data.items).toEqual([])
  })

  it('filters agree with matchesFilter: prompts only prompt posts, projects only posts with a repo', async () => {
    const made = [
      await insertPost(a.id, 9, { type: 'text', caption: 'plain' }),
      await insertPost(a.id, 8, { type: 'prompt', prompt: 'p' }),
      await insertPost(a.id, 7, { type: 'prompt', prompt: 'p+repo', repo: REPO }),
      await insertPost(a.id, 6, { type: 'link', url: 'https://example.com/' }),
      await insertPost(a.id, 5, { type: 'link', url: 'https://github.com/mdn/dom-examples', repo: REPO }),
      await insertPost(a.id, 4, { type: 'video', video: { source: 'youtube', id: 'jNQXAC9IVRw', url: 'https://youtu.be/jNQXAC9IVRw' } }),
    ]
    for (const filter of ['all', 'prompts', 'projects'] as const) {
      const expected = made
        .filter((p) => matchesFilter(p, filter))
        .map((p) => p.id)
        .reverse()
      const got = (await feed(b, { filter })).data.items.map((p) => p.id)
      expect(got, filter).toEqual(expected)
    }
    expect((await feed(b, { filter: 'projects' })).data.items).toHaveLength(2)
    expect((await feed(b, { filter: 'prompts' })).data.items.every((p) => p.type === 'prompt')).toBe(true)
  })

  it('likedIds holds the posts the viewer liked, and latestComments the 2 latest per post, oldest first', async () => {
    const p1 = await insertPost(a.id, 5)
    const p2 = await insertPost(a.id, 4)
    const quiet = await insertPost(a.id, 3)
    await as(b)('PUT', DATA_ROUTES.postLike(p1.id))
    await as(c)('PUT', DATA_ROUTES.postLike(p2.id))
    for (const text of ['one', 'two', 'three']) {
      const res = await as(c)<Comment>('POST', DATA_ROUTES.postComments(p1.id), { body: text })
      expect(res.status).toBe(201)
    }
    await as(d)('POST', DATA_ROUTES.postComments(p2.id), { body: 'solo' })

    const res = await feed(b)
    expect(res.data.likedIds).toEqual([p1.id])
    expect(res.data.latestComments[p1.id]!.map((x) => x.body)).toEqual(['two', 'three'])
    expect(res.data.latestComments[p2.id]!.map((x) => x.body)).toEqual(['solo'])
    expect(quiet.id in res.data.latestComments).toBe(false)
    expect(res.data.items.find((p) => p.id === p1.id)).toMatchObject({ likeCount: 1, commentCount: 3 })
    expect((await feed(c)).data.likedIds).toEqual([p2.id])
  })

  it('latestLiker holds the newest liker of each liked post, as a user without email, on both feeds and the single post', async () => {
    const p1 = await insertPost(a.id, 5)
    const p2 = await insertPost(a.id, 4)
    const quiet = await insertPost(a.id, 3)
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000)
    await db()
      .insert(likes)
      .values([
        { postId: p1.id, userId: b.id, createdAt: at(30) },
        { postId: p1.id, userId: d.id, createdAt: at(10) }, // newest on p1
        { postId: p1.id, userId: c.id, createdAt: at(20) },
        { postId: p2.id, userId: c.id, createdAt: at(1) },
      ])
    for (const res of [await feed(b), await as(b)<FeedPageWire>('GET', DATA_ROUTES.userPosts(a.id))]) {
      expect(Object.keys(res.data.latestLiker).sort()).toEqual([p1.id, p2.id].sort())
      expect(res.data.latestLiker[p1.id]).toMatchObject({ id: d.id, displayName: 'Dee Reader', role: 'member' })
      expect(res.data.latestLiker[p2.id]!.id).toBe(c.id)
      expect(res.text).not.toMatch(/"email"|@x\.io/)
    }
    const one = await as(b)<PostWire>('GET', DATA_ROUTES.post(p1.id))
    expect(one.data).toMatchObject({ id: p1.id, authorId: a.id })
    expect(Object.keys(one.data.latestLiker)).toEqual([p1.id])
    expect(one.data.latestLiker[p1.id]!.id).toBe(d.id)
    expect(one.text).not.toMatch(/"email"|@x\.io/)
    expect((await as(b)<PostWire>('GET', DATA_ROUTES.post(quiet.id))).data.latestLiker).toEqual({})
  })

  it('topReactions holds the top 3 only when a non-like reaction exists; reactionOf holds the caller non-like reactions (UX-spec §9.3)', async () => {
    const mixed = await insertPost(a.id, 6)
    const plain = await insertPost(a.id, 5)
    const quiet = await insertPost(a.id, 4)
    await db()
      .insert(likes)
      .values([
        { postId: mixed.id, userId: b.id, reaction: 'like' },
        { postId: mixed.id, userId: c.id, reaction: 'like' },
        { postId: mixed.id, userId: d.id, reaction: 'fire' },
        { postId: plain.id, userId: b.id, reaction: 'like' },
        { postId: plain.id, userId: d.id, reaction: 'like' },
      ])
    const first = await feed(b)
    const byId = (id: string) => first.data.items.find((p) => p.id === id)!
    expect(byId(mixed.id).topReactions).toEqual(['like', 'fire'])
    expect('topReactions' in byId(plain.id)).toBe(false)
    expect('topReactions' in byId(quiet.id)).toBe(false)
    expect(first.data.reactionOf).toEqual({}) // b only has a plain like; likedIds still lists both
    expect(first.data.likedIds.sort()).toEqual([mixed.id, plain.id].sort())
    const fire = await feed(d)
    expect(fire.data.reactionOf).toEqual({ [mixed.id]: 'fire' })
    expect(fire.data.likedIds.sort()).toEqual([mixed.id, plain.id].sort())
    // the user post list and the single post answer the same
    const list = await as(d)<FeedPageWire>('GET', DATA_ROUTES.userPosts(a.id))
    expect(list.data.items.find((p) => p.id === mixed.id)!.topReactions).toEqual(['like', 'fire'])
    expect(list.data.reactionOf).toEqual({ [mixed.id]: 'fire' })
    const one = await as(d)<PostWire>('GET', DATA_ROUTES.post(mixed.id))
    expect(one.data.topReactions).toEqual(['like', 'fire'])
    expect(one.data.reactionOf).toEqual({ [mixed.id]: 'fire' })
    const other = await as(b)<PostWire>('GET', DATA_ROUTES.post(mixed.id))
    expect(other.data.reactionOf).toEqual({})
    expect('topReactions' in (await as(b)<PostWire>('GET', DATA_ROUTES.post(plain.id))).data).toBe(false)
  })

  it('orders the top 3 by people then by the set order, and a replace shows in the next page', async () => {
    const post = await insertPost(a.id, 5)
    await db()
      .insert(likes)
      .values([
        { postId: post.id, userId: b.id, reaction: 'wow' },
        { postId: post.id, userId: c.id, reaction: 'wow' },
        { postId: post.id, userId: d.id, reaction: 'insight' },
        { postId: post.id, userId: admin.id, reaction: 'laugh' },
      ])
    expect((await feed(a)).data.items[0]!.topReactions).toEqual(['wow', 'laugh', 'insight'])
    await as(b)('PUT', DATA_ROUTES.postLike(post.id), { reaction: 'insight' })
    expect((await feed(a)).data.items[0]!.topReactions).toEqual(['insight', 'laugh', 'wow'])
  })

  it('authors holds each author on the page once, as a user without email, on both feeds', async () => {
    await insertPost(a.id, 5)
    await insertPost(a.id, 4)
    await insertPost(b.id, 3)
    const res = await feed(c)
    expect(Object.keys(res.data.authors).sort()).toEqual([a.id, b.id].sort())
    expect(res.data.authors[a.id]).toMatchObject({ id: a.id, displayName: 'Ava Author', role: 'member' })
    expect(res.text).not.toMatch(/"email"|@x\.io/)
    const mine = await as(c)<FeedPageWire>('GET', DATA_ROUTES.userPosts(b.id))
    expect(Object.keys(mine.data.authors)).toEqual([b.id])
  })

  it('runs the same number of statements for 2 posts as for 10 (no query per post)', async () => {
    const statements = async (n: number) => {
      await clearContent(db())
      for (let i = 0; i < n; i++) {
        const post = await insertPost([a, b, d, admin][i % 4]!.id, 20 - i)
        await db().insert(comments).values({ id: `c-${n}-${i}`, postId: post.id, authorId: b.id, body: 'x' })
        await db().insert(likes).values({ postId: post.id, userId: c.id, reaction: i % 2 === 0 ? 'fire' : 'like' })
      }
      const pool = db().$client as unknown as { query: (...args: unknown[]) => unknown }
      const original = pool.query.bind(pool)
      let count = 0
      pool.query = (...args: unknown[]) => {
        count++
        return original(...args)
      }
      let page: Awaited<ReturnType<typeof feed>>
      try {
        page = await feed(c)
      } finally {
        pool.query = original
      }
      expect(Object.keys(page.data.latestLiker)).toHaveLength(n)
      expect(Object.keys(page.data.authors)).toHaveLength(Math.min(n, 4))
      expect(page.data.items.filter((p) => p.topReactions).length).toBe(Math.ceil(n / 2)) // the reactions came with the page, not one query per post
      expect(Object.keys(page.data.reactionOf)).toHaveLength(Math.ceil(n / 2))
      return count
    }
    const few = await statements(2)
    const many = await statements(10)
    expect(few).toBeGreaterThan(0)
    expect(many).toBe(few)
  })
})

describe('GET /users/:id/posts and GET /posts/:id', () => {
  it('lists one person posts newest first with paging, and 404s for an unknown person or post', async () => {
    const mine = [await insertPost(a.id, 6), await insertPost(a.id, 5), await insertPost(a.id, 4)]
    await insertPost(b.id, 3)
    const first = await as(c)<FeedPageWire>('GET', DATA_ROUTES.userPosts(a.id, { limit: 2 }))
    expect(first.data.items.map((p) => p.id)).toEqual([mine[2]!.id, mine[1]!.id])
    expect(first.data.hasMore).toBe(true)
    const second = await as(c)<FeedPageWire>('GET', DATA_ROUTES.userPosts(a.id, { limit: 2, before: first.data.nextCursor! }))
    expect(second.data.items.map((p) => p.id)).toEqual([mine[0]!.id])
    expect((await as(c)('GET', DATA_ROUTES.userPosts('nobody'))).status).toBe(404)
    expect((await as(c)('GET', DATA_ROUTES.post('nope'))).status).toBe(404)
    expect((await as(c)<Post>('GET', DATA_ROUTES.post(mine[0]!.id))).data).toMatchObject({ id: mine[0]!.id, authorId: a.id })
  })
})

describe('POST /posts', () => {
  it('creates a post by the session person with counters at 0 and returns 201', async () => {
    const res = await as(a)<Post>('POST', DATA_ROUTES.posts(), {
      type: 'prompt',
      caption: 'Hi',
      prompt: 'Do the thing',
      model: 'Claude Opus 5.5',
      repo: { ...REPO, url: 'https://www.github.com/mdn/dom-examples/' },
    })
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ type: 'prompt', authorId: a.id, likeCount: 0, commentCount: 0, caption: 'Hi' })
    // The stored repo url is the canonical one.
    expect((res.data as unknown as { repo: { url: string } }).repo.url).toBe('https://github.com/mdn/dom-examples')
    const [row] = await db().select().from(posts).where(eq(posts.id, res.data.id))
    expect(row).toMatchObject({ hasRepo: true, likeCount: 0, commentCount: 0, isSeed: false, editedAt: null })
    expect(res.data).not.toHaveProperty('editedAt')
  })

  it('stores a client-sent repo bare: its snapshot and a Pages or homepage live URL are dropped, an author URL stays (M6.3 review)', async () => {
    const snapshot = { description: 'fake', language: 'Rust', stars: 999_999, pushedAt: '2026-12-02T00:00:00Z', defaultBranch: 'x', fetchedAt: '2026-12-07T00:00:00Z' }
    const urls: string[] = []
    const listener = ({ request }: { request: Request }) => urls.push(request.url)
    msw.events.on('request:start', listener)
    const create = async (repo: Record<string, unknown>) => {
      const res = await as(a)<Post & { repo?: unknown }>('POST', DATA_ROUTES.posts(), { type: 'prompt', prompt: 'p', repo: { ...REPO, ...repo } })
      expect(res.status).toBe(201)
      const [row] = await db().select().from(posts).where(eq(posts.id, res.data.id))
      return { sent: res.data.repo, stored: (row!.body as { repo?: unknown }).repo }
    }
    try {
      const faked = await create({ liveUrl: 'https://evil.example/', liveUrlSource: 'pages', snapshot })
      expect(faked).toEqual({ sent: REPO, stored: REPO })
      expect((await create({ liveUrl: 'https://evil.example/', liveUrlSource: 'homepage' })).stored).toEqual(REPO)
      expect((await create({ liveUrl: 'https://evil.example/' })).stored).toEqual(REPO)
      const author = { liveUrl: 'https://mine.example/', liveUrlSource: 'author' }
      expect(await create({ ...author, snapshot })).toEqual({ sent: { ...REPO, ...author }, stored: { ...REPO, ...author } })
    } finally {
      msw.events.removeListener('request:start', listener)
    }
    // Stored bare: the card's refresh (PUT /posts/:id/repo) fetches the facts later, so creating calls nobody.
    expect(urls).toEqual([])
  })

  it("makes a link post's repo the one its url names, and drops a repo its url does not name", async () => {
    const link = async (url: string, repo: Record<string, unknown>) => {
      const res = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'link', url, repo })
      expect(res.status).toBe(201)
      const [row] = await db().select().from(posts).where(eq(posts.id, res.data.id))
      return { repo: (row!.body as { repo?: unknown }).repo, hasRepo: row!.hasRepo }
    }
    const other = { owner: 'someone', name: 'other', url: 'https://github.com/someone/other', liveUrl: 'https://mine.example/', liveUrlSource: 'author' }
    expect(await link('https://github.com/mdn/dom-examples/tree/main', other)).toEqual({ repo: REPO, hasRepo: true })
    expect(await link('https://example.com/a', other)).toEqual({ repo: undefined, hasRepo: false })
    // The same repository (any letter case) keeps the author's live site.
    const same = { ...REPO, owner: 'MDN', url: 'https://github.com/MDN/dom-examples', liveUrl: 'https://mine.example/', liveUrlSource: 'author' }
    expect(await link('https://github.com/mdn/dom-examples', same)).toEqual({
      repo: { ...REPO, liveUrl: 'https://mine.example/', liveUrlSource: 'author' },
      hasRepo: true,
    })
  })

  it('accepts a code post and a prompt with a listing (MK.5; the listing rules are in listings-write.db.test.ts)', async () => {
    const listing = { title: 'T', category: 'prompts', tags: [] }
    for (const body of [{ type: 'prompt', prompt: 'p', listing }, { type: 'code', code: 'a' }, { type: 'code', code: 'a', listing }]) {
      const res = await as(a)('POST', DATA_ROUTES.posts(), body)
      expect(res.status, JSON.stringify(body)).toBe(201)
    }
    expect(await db().select().from(posts)).toHaveLength(3)
  })

  it('takes the author from the session: a body naming another author or counters is refused', async () => {
    for (const extra of [{ authorId: b.id }, { likeCount: 99 }, { id: 'mine' }, { isSeed: true }]) {
      expect((await as(a)('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'x', ...extra })).status).toBe(400)
    }
    expect(await db().select().from(posts)).toHaveLength(0)
  })

  it('refuses an image post, a 5,001-character caption, a text post with no caption and bad links; accepts 5,000 code points', async () => {
    const bad: unknown[] = [
      { type: 'image', caption: 'x' },
      { type: 'text', caption: 'x'.repeat(5001) },
      { type: 'text', caption: '😀'.repeat(5001) },
      { type: 'text', caption: '   ' },
      { type: 'text' },
      { type: 'video', video: { source: 'youtube', id: 'short', url: 'https://youtu.be/short' } },
      { type: 'prompt', prompt: '   ' },
      { type: 'link', url: 'javascript:alert(1)' },
      { type: 'prompt', prompt: 'x'.repeat(20001) },
      'not an object',
    ]
    for (const body of bad) {
      const res = await as(a)('POST', DATA_ROUTES.posts(), body)
      expect(res.status, JSON.stringify(body).slice(0, 50)).toBe(400)
      expect(res.error?.code).toBe('invalid_input')
    }
    expect(await db().select().from(posts)).toHaveLength(0)
    expect((await as(a)('POST', DATA_ROUTES.posts(), { type: 'text', caption: '😀'.repeat(5000) })).status).toBe(201)
    expect((await as(a)('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'x'.repeat(5000) })).status).toBe(201)
  })

  it('answers 400 for a body that is not JSON', async () => {
    const res = await as(a)('POST', DATA_ROUTES.posts(), '{nope')
    expect(res.status).toBe(400)
  })

  it('the 11th post within 10 minutes is 429 rate_limited and nothing is stored for it', async () => {
    for (let i = 0; i < 10; i++) expect((await as(a)('POST', DATA_ROUTES.posts(), { type: 'text', caption: `n${i}` })).status).toBe(201)
    const res = await as(a)('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'one too many' })
    expect(res.status).toBe(429)
    expect(res.error?.code).toBe('rate_limited')
    expect(await db().select().from(posts).where(eq(posts.authorId, a.id))).toHaveLength(10)
    // The limit is per person.
    expect((await as(b)('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'fine' })).status).toBe(201)
  })

  it('twelve posts at once by one person: exactly 10 get through (the limit is exact under concurrency)', async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => as(a)('POST', DATA_ROUTES.posts(), { type: 'text', caption: `race ${i}` })),
    )
    expect(results.filter((r) => r.status === 201)).toHaveLength(10)
    expect(results.filter((r) => r.status === 429)).toHaveLength(2)
    expect(await db().select().from(posts).where(eq(posts.authorId, a.id))).toHaveLength(10)
  })

  it('posts older than the 10-minute window no longer count', async () => {
    for (let i = 0; i < 10; i++) await insertPost(a.id, 1, { type: 'text', caption: `old ${i}` })
    expect((await as(a)('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'ok now' })).status).toBe(201)
  })

  it('alerts each friend exactly once: B gets a friend_post alert; C (preference off), the author and strangers none', async () => {
    await befriend(db(), a.id, b.id)
    await befriend(db(), a.id, c.id)
    await db().update(alertPrefs).set({ friendPost: false }).where(eq(alertPrefs.userId, c.id))
    const res = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'news' })
    const rows = await db().select().from(notifications)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ recipientId: b.id, type: 'friend_post', actorIds: [a.id], postId: res.data.id, readAt: null, groupKey: null })
    // The friendship works in the other direction too.
    await as(b)('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'back' })
    expect(
      await db().select().from(notifications).where(and(eq(notifications.recipientId, a.id), eq(notifications.type, 'friend_post'))),
    ).toHaveLength(1)
  })
})

describe('PATCH /posts/:id', () => {
  it('lets the author edit and sets editedAt; the type stays and the counters are untouched', async () => {
    const created = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'prompt', caption: 'old', prompt: 'p1', model: 'M1', output: 'o1' })
    await as(b)('PUT', DATA_ROUTES.postLike(created.data.id))
    const res = await as(a)<Post & { prompt: string; model?: string; output?: string }>('PATCH', DATA_ROUTES.post(created.data.id), {
      caption: 'new',
      prompt: 'p2',
      model: '',
      output: 'o2',
    })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ type: 'prompt', caption: 'new', prompt: 'p2', output: 'o2', likeCount: 1 })
    expect(res.data.model).toBeUndefined()
    expect(res.data.editedAt).toEqual(expect.any(String))
    const [row] = await db().select().from(posts).where(eq(posts.id, created.data.id))
    expect(row!.editedAt).not.toBeNull()
    expect(row!.type).toBe('prompt')
  })

  describe('a code post (MK.5)', () => {
    const CODE = 'if (a) {\r\n\treturn 1  \r\n}\r\n'
    const code = (extra: object = {}) =>
      as(a)<Post & { code: string; language?: string; sourceUrl?: string }>('POST', DATA_ROUTES.posts(), { type: 'code', code: CODE, language: 'js', sourceUrl: 'https://github.com/a/b', ...extra })
    const body = async (id: string) => (await db().select().from(posts).where(eq(posts.id, id)))[0]!

    it('edits the caption alone: the code, language and source stay and edited_at is set', async () => {
      const created = await code({ caption: 'old' })
      const res = await as(a)<Post & { code: string }>('PATCH', DATA_ROUTES.post(created.data.id), { caption: 'new' })
      expect(res.status).toBe(200)
      expect(res.data).toMatchObject({ type: 'code', caption: 'new', code: CODE, language: 'js', sourceUrl: 'https://github.com/a/b' })
      expect((await body(created.data.id)).editedAt).not.toBeNull()
    })

    it('a code patch is stored as sent: CRLF, tabs and trailing spaces stay', async () => {
      const created = await code()
      const next = '\r\n\tx = 1 \r\n\t\ty\r\n'
      const res = await as(a)<Post & { code: string }>('PATCH', DATA_ROUTES.post(created.data.id), { code: next })
      expect(res.status).toBe(200)
      expect(res.data.code).toBe(next)
      expect((await body(created.data.id)).body).toMatchObject({ code: next, language: 'js' })
      expect((await body(created.data.id)).hasRepo).toBe(false)
    })

    it("language: '' and sourceUrl: '' remove them; a new language is trimmed; a source that is not GitHub is refused", async () => {
      const created = await code()
      const removed = await as(a)<Post>('PATCH', DATA_ROUTES.post(created.data.id), { language: '', sourceUrl: '' })
      expect(removed.status).toBe(200)
      expect((await body(created.data.id)).body).toEqual({ code: CODE })
      expect((await as(a)<Post & { language?: string }>('PATCH', DATA_ROUTES.post(created.data.id), { language: ' Rust ' })).data.language).toBe('Rust')
      for (const patch of [{ sourceUrl: 'https://gitlab.com/a/b' }, { code: '   ' }, { code: 'a\u0000' }]) {
        expect((await as(a)('PATCH', DATA_ROUTES.post(created.data.id), patch)).status, JSON.stringify(patch)).toBe(400)
      }
    })

    it('a code post has no url, prompt or model to edit', async () => {
      const created = await code()
      for (const patch of [{ url: 'https://example.com' }, { prompt: 'x' }, { model: 'x' }]) {
        expect((await as(a)('PATCH', DATA_ROUTES.post(created.data.id), patch)).status, JSON.stringify(patch)).toBe(400)
      }
    })

    it('a patch that changes nothing leaves edited_at alone', async () => {
      const created = await code()
      await as(a)('PATCH', DATA_ROUTES.post(created.data.id), { code: CODE, language: 'js' })
      expect((await body(created.data.id)).editedAt).toBeNull()
    })
  })

  it('is 403 for a non-author, 403 for an admin, and the post is unchanged (Review focus 9)', async () => {
    const created = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'mine' })
    for (const who of [b, admin]) {
      const res = await as(who)('PATCH', DATA_ROUTES.post(created.data.id), { caption: 'hijacked' })
      expect(res.status, who.name).toBe(403)
      expect(res.error?.code).toBe('forbidden')
    }
    const [row] = await db().select().from(posts).where(eq(posts.id, created.data.id))
    expect(row).toMatchObject({ caption: 'mine', editedAt: null })
  })

  it('refuses fields the post type does not have, an empty edit, a blank text caption and over-long values; unknown post is 404', async () => {
    const text = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'keep' })
    const prompt = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'prompt', prompt: 'p' })
    const video = await as(a)<Post>('POST', DATA_ROUTES.posts(), {
      type: 'video',
      video: { source: 'youtube', id: 'jNQXAC9IVRw', url: 'https://youtu.be/jNQXAC9IVRw' },
    })
    const cases: Array<[string, unknown]> = [
      [text.data.id, { prompt: 'x' }],
      [text.data.id, { url: 'https://example.com' }],
      [text.data.id, {}],
      [text.data.id, { caption: '  ' }],
      [text.data.id, { caption: 'x'.repeat(5001) }],
      [prompt.data.id, { url: 'https://example.com' }],
      [prompt.data.id, { prompt: '' }],
      [prompt.data.id, { model: 'x'.repeat(61) }],
      [video.data.id, { url: 'https://example.com' }],
      [text.data.id, { type: 'prompt' }],
      [text.data.id, { authorId: b.id }],
    ]
    for (const [id, body] of cases) {
      const res = await as(a)('PATCH', DATA_ROUTES.post(id), body)
      expect(res.status, JSON.stringify(body)).toBe(400)
    }
    expect((await as(a)('PATCH', DATA_ROUTES.post('missing'), { caption: 'x' })).status).toBe(404)
    const [row] = await db().select().from(posts).where(eq(posts.id, text.data.id))
    expect(row).toMatchObject({ caption: 'keep', editedAt: null })
  })

  it('clears a caption on a non-text post, drops a stale link preview on a new url, and ignores an edit that changes nothing', async () => {
    const link = await as(a)<Post>('POST', DATA_ROUTES.posts(), {
      type: 'link',
      caption: 'c',
      url: 'https://example.com/a',
      preview: { url: 'https://example.com/a', title: 'Old', fetchedAt: '2026-01-01T00:00:00Z' },
    })
    const same = await as(a)<Post>('PATCH', DATA_ROUTES.post(link.data.id), { caption: 'c', url: 'https://example.com/a' })
    expect(same.data.editedAt).toBeUndefined()
    const changed = await as(a)<Post & { url: string; preview?: unknown }>('PATCH', DATA_ROUTES.post(link.data.id), {
      caption: '',
      url: 'https://example.com/b',
    })
    expect(changed.data).toMatchObject({ url: 'https://example.com/b' })
    expect(changed.data.preview).toBeUndefined()
    expect(changed.data.caption).toBeUndefined()
    expect(changed.data.editedAt).toEqual(expect.any(String))
  })

  it("makes a link post's repo follow its new url, so the card and the projects filter never show the old one", async () => {
    const live = { ...REPO, liveUrl: 'https://mdn.github.io/dom-examples/', liveUrlSource: 'author' as const }
    const { id } = (await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'link', url: REPO.url, repo: live })).data
    const edit = async (url: string) => {
      const res = await as(a)<Post & { repo?: unknown }>('PATCH', DATA_ROUTES.post(id), { url })
      const [row] = await db().select().from(posts).where(eq(posts.id, id))
      return { repo: res.data.repo, hasRepo: row!.hasRepo }
    }
    // Another address of the same repository keeps what is known about it.
    expect(await edit(`${REPO.url}/tree/main`)).toEqual({ repo: live, hasRepo: true })
    expect(await edit('https://github.com/mdn/webaudio-examples.git')).toEqual({
      repo: { owner: 'mdn', name: 'webaudio-examples', url: 'https://github.com/mdn/webaudio-examples' },
      hasRepo: true,
    })
    expect(await edit('https://example.com/b')).toEqual({ repo: undefined, hasRepo: false })
    expect(await edit(REPO.url)).toEqual({ repo: REPO, hasRepo: true })
  })

  it("leaves a prompt post's repo alone when its text is edited", async () => {
    const { id } = (await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'prompt', prompt: 'one', repo: REPO })).data
    const res = await as(a)<Post & { repo?: unknown }>('PATCH', DATA_ROUTES.post(id), { prompt: 'two' })
    expect(res.data.repo).toEqual(REPO)
  })
})

describe('DELETE /posts/:id', () => {
  it('is 403 for a member who is not the author and the post stays (Review focus 9)', async () => {
    const created = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'mine' })
    const res = await as(b)('DELETE', DATA_ROUTES.post(created.data.id))
    expect(res.status).toBe(403)
    expect(await db().select().from(posts).where(eq(posts.id, created.data.id))).toHaveLength(1)
  })

  it('lets the author delete, and an admin delete anyone post (204); a second delete is 404', async () => {
    const mine = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'x' })
    expect((await as(a)('DELETE', DATA_ROUTES.post(mine.data.id))).status).toBe(204)
    expect((await as(a)('DELETE', DATA_ROUTES.post(mine.data.id))).status).toBe(404)
    const theirs = await as(b)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'y' })
    const res = await as(admin)('DELETE', DATA_ROUTES.post(theirs.data.id))
    expect(res.status).toBe(204)
    expect(res.text).toBe('')
    expect(await db().select().from(posts)).toHaveLength(0)
  })

  it('removes the comments, likes and alerts of the post, and leaves other posts alone', async () => {
    const doomed = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'doomed' })
    const kept = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'kept' })
    for (const post of [doomed, kept]) {
      await as(b)('PUT', DATA_ROUTES.postLike(post.data.id))
      await as(c)('POST', DATA_ROUTES.postComments(post.data.id), { body: 'hi' })
    }
    expect(await db().select().from(notifications).where(eq(notifications.postId, doomed.data.id))).toHaveLength(2)
    await as(a)('DELETE', DATA_ROUTES.post(doomed.data.id))
    expect(await db().select().from(comments).where(eq(comments.postId, doomed.data.id))).toHaveLength(0)
    expect(await db().select().from(likes).where(eq(likes.postId, doomed.data.id))).toHaveLength(0)
    expect(await db().select().from(notifications).where(eq(notifications.postId, doomed.data.id))).toHaveLength(0)
    expect(await db().select().from(comments).where(eq(comments.postId, kept.data.id))).toHaveLength(1)
    expect(await db().select().from(notifications).where(eq(notifications.postId, kept.data.id))).toHaveLength(2)
  })

  it('removes the friend_post alerts of the post too', async () => {
    await befriend(db(), a.id, b.id)
    const created = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'x' })
    expect(await db().select().from(notifications)).toHaveLength(1)
    await as(a)('DELETE', DATA_ROUTES.post(created.data.id))
    expect(await db().select().from(notifications)).toHaveLength(0)
  })
})

describe('PUT /posts/:id/repo (PLAN M6.3: the server fetches the snapshot and resolves the live site)', () => {
  // GitHub's answer for mdn/dom-examples; each test serves its own.
  const github = (extra: Record<string, unknown> = {}) => ({
    ...githubFixture('repo-plain'),
    name: 'dom-examples',
    full_name: 'mdn/dom-examples',
    owner: { login: 'mdn' },
    html_url: 'https://github.com/mdn/dom-examples',
    description: 'fresh',
    language: 'JavaScript',
    stargazers_count: 99,
    pushed_at: '2026-12-01T00:00:00Z',
    default_branch: 'main',
    homepage: '',
    has_pages: false,
    ...extra,
  })
  const pagesUrl = 'https://mdn.github.io/dom-examples/'
  // What the client sends: its own snapshot and live URL, both of which the server ignores.
  const clientSnapshot = {
    description: 'client',
    language: 'Rust',
    stars: 5,
    pushedAt: '2026-12-02T00:00:00Z',
    defaultBranch: 'dev',
    fetchedAt: '2026-12-07T00:00:00Z',
  }
  const sent = { ...REPO, liveUrl: 'https://evil.example/', liveUrlSource: 'pages', snapshot: clientSnapshot }
  type WithRepo = Post & {
    repo: { liveUrl?: string; liveUrlSource?: string; snapshot?: { stars: number; description?: string; fetchedAt: string } }
  }

  // A fresh app per test: the repo lookup caches GitHub's answer per route set, and each test serves a different one.
  let put: (p: Person, id: string, body?: unknown) => Promise<number>
  beforeEach(() => {
    const fresh = createTestApp(handle.db)
    put = async (p, id, body = sent) => (await client(fresh, p.cookie)('PUT', DATA_ROUTES.postRepo(id), body)).status
  })
  const read = async (id: string) => (await as(c)<WithRepo>('GET', DATA_ROUTES.post(id))).data

  // A post stored with facts from an earlier refresh (POST /posts itself stores a repo bare since M6.5).
  async function repoPost(repo: Record<string, unknown> = {}) {
    return insertPost(a.id, 5, {
      type: 'prompt',
      prompt: 'p',
      repo: { ...REPO, snapshot: { ...clientSnapshot, stars: 1, description: 'old' }, ...repo } as RepoRef,
    })
  }

  it('lets another person refresh: the snapshot is GitHub\'s, a client-sent one is ignored, editedAt does not move', async () => {
    msw.use(repoHandler(github()))
    const post = await repoPost()
    const before = Date.now()
    expect(await put(b, post.id)).toBe(200)
    const after = await read(post.id)
    expect(after.repo.snapshot).toMatchObject({
      description: 'fresh',
      language: 'JavaScript',
      stars: 99,
      pushedAt: '2026-12-01T00:00:00Z',
      defaultBranch: 'main',
    })
    expect(Date.parse(after.repo.snapshot!.fetchedAt)).toBeGreaterThanOrEqual(before - 1000)
    expect(after.editedAt).toBeUndefined()
  })

  it('omits a null description or language, and cuts a description over the stored limit', async () => {
    msw.use(repoHandler(github({ description: 'd'.repeat(600), language: null })))
    const post = await repoPost()
    expect(await put(b, post.id)).toBe(200)
    const snapshot = (await read(post.id)).repo.snapshot as Record<string, unknown>
    expect(snapshot.description).toBe('d'.repeat(500))
    expect('language' in snapshot).toBe(false)
  })

  it('resolves the live site itself: a confirmed Pages site replaces an author URL, and a client-sent liveUrl is ignored', async () => {
    msw.use(
      repoHandler(github({ has_pages: true, homepage: 'https://x.vercel.app' })),
      http.get(pagesUrl, () => new HttpResponse('<html></html>', { headers: { 'Content-Type': 'text/html' } })),
    )
    const post = await repoPost({ liveUrl: 'https://mine.example/', liveUrlSource: 'author' })
    expect(await put(b, post.id)).toBe(200)
    expect((await read(post.id)).repo).toMatchObject({ liveUrl: pagesUrl, liveUrlSource: 'pages' })
  })

  it('uses the homepage when there is no Pages site', async () => {
    msw.use(repoHandler(github({ homepage: 'https://x.vercel.app' })))
    const post = await repoPost()
    expect(await put(b, post.id)).toBe(200)
    expect((await read(post.id)).repo).toMatchObject({ liveUrl: 'https://x.vercel.app', liveUrlSource: 'homepage' })
  })

  it('keeps an existing author URL when GitHub finds nothing, even when the body carries another liveUrl', async () => {
    msw.use(repoHandler(github()))
    const post = await repoPost({ liveUrl: 'https://mine.example/', liveUrlSource: 'author' })
    expect(await put(b, post.id)).toBe(200)
    expect((await read(post.id)).repo).toMatchObject({ liveUrl: 'https://mine.example/', liveUrlSource: 'author' })
  })

  it('drops a Pages or homepage URL that GitHub no longer gives', async () => {
    msw.use(repoHandler(github()))
    const post = await repoPost({ liveUrl: 'https://x.vercel.app', liveUrlSource: 'homepage' })
    expect(await put(b, post.id)).toBe(200)
    const repo = (await read(post.id)).repo
    expect(repo.liveUrl).toBeUndefined()
    expect(repo.liveUrlSource).toBeUndefined()
  })

  it('answers 200 with the refreshed post', async () => {
    msw.use(repoHandler(github()))
    const post = await repoPost()
    const res = await client(createTestApp(handle.db), b.cookie)<WithRepo>('PUT', DATA_ROUTES.postRepo(post.id), sent)
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ id: post.id, repo: { snapshot: { stars: 99, description: 'fresh' } } })
  })

  it('is a no-op for a stored snapshot under 10 minutes old (server clock): the stored post, and GitHub is not called (I4)', async () => {
    const recent = { ...clientSnapshot, stars: 7, fetchedAt: new Date(Date.now() - 9 * 60_000).toISOString() }
    const post = await insertPost(a.id, 5, { type: 'prompt', prompt: 'p', repo: { ...REPO, snapshot: recent } })
    const urls: string[] = []
    const listener = ({ request }: { request: Request }) => urls.push(request.url)
    msw.events.on('request:start', listener)
    try {
      const res = await client(createTestApp(handle.db), b.cookie)<WithRepo>('PUT', DATA_ROUTES.postRepo(post.id), sent)
      expect(res.status).toBe(200)
      expect(res.data.repo.snapshot).toEqual(recent)
    } finally {
      msw.events.removeListener('request:start', listener)
    }
    expect(urls).toEqual([])
  })

  it('keeps a stored snapshot fetched later than this one (a concurrent refresh), within the clock-skew window', async () => {
    msw.use(repoHandler(github()))
    const later = { ...clientSnapshot, stars: 7, fetchedAt: new Date(Date.now() + 2 * 60_000).toISOString() }
    const post = await insertPost(a.id, 5, { type: 'prompt', prompt: 'p', repo: { ...REPO, snapshot: later } })
    expect(await put(b, post.id)).toBe(200)
    expect((await read(post.id)).repo.snapshot!.stars).toBe(7)
  })

  it('replaces a stored snapshot dated more than 5 minutes ahead, which would otherwise block every refresh', async () => {
    msw.use(repoHandler(github()))
    for (const fetchedAt of ['2099-01-01T00:00:00Z', new Date(Date.now() + 10 * 60_000).toISOString()]) {
      const future = { ...clientSnapshot, stars: 7, fetchedAt }
      const post = await insertPost(a.id, 5, { type: 'prompt', prompt: 'p', repo: { ...REPO, liveUrl: 'https://fake.example/', liveUrlSource: 'pages', snapshot: future } })
      expect(await put(b, post.id)).toBe(200)
      const repo = (await read(post.id)).repo
      expect(repo.snapshot!.stars).toBe(99)
      expect(Date.parse(repo.snapshot!.fetchedAt)).toBeLessThanOrEqual(Date.now())
      expect(repo.liveUrl).toBeUndefined()
    }
  })

  it('answers GitHub\'s failures (404 not_found, 429 rate_limited, 502 upstream_error) and changes nothing', async () => {
    const post = await repoPost()
    const cases = [
      [404, {}, 404],
      [403, { 'x-ratelimit-remaining': '0' }, 429],
      [500, {}, 502],
    ] as const
    for (const [status, headers, expected] of cases) {
      msw.resetHandlers()
      msw.use(http.get(`${GITHUB_API}/repos/mdn/dom-examples`, () => HttpResponse.json({ message: 'x' }, { status, headers })))
      const fresh = createTestApp(handle.db)
      expect((await client(fresh, b.cookie)('PUT', DATA_ROUTES.postRepo(post.id), sent)).status).toBe(expected)
    }
    expect((await read(post.id)).repo.snapshot).toMatchObject({ stars: 1, description: 'old' })
  })

  it('compares owner and name case-insensitively, but is 400 for another repo or a post with no repo, 404 for no post, without calling GitHub', async () => {
    msw.use(repoHandler(github()))
    const post = await repoPost()
    expect(await put(b, post.id, { ...REPO, owner: 'MDN', url: 'https://github.com/MDN/dom-examples' })).toBe(200)
    const plain = await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'x' })
    const urls: string[] = []
    const listener = ({ request }: { request: Request }) => urls.push(request.url)
    msw.events.on('request:start', listener)
    try {
      for (const other of [
        { owner: 'someone', name: 'dom-examples' },
        { owner: 'mdn', name: 'webaudio-examples' },
      ]) {
        expect(await put(b, post.id, { ...other, url: `https://github.com/${other.owner}/${other.name}` })).toBe(400)
      }
      expect(await put(b, plain.data.id, REPO)).toBe(400)
      expect(await put(b, 'nope', REPO)).toBe(404)
      expect(await put(b, post.id, { ...REPO, url: 'https://example.com/x' })).toBe(400)
      expect(await put(b, post.id, { ...REPO, bogus: true })).toBe(400)
    } finally {
      msw.events.removeListener('request:start', listener)
    }
    expect(urls).toEqual([])
  })
})

describe('GET /models', () => {
  it('lists the distinct models of prompt posts, most recently used first, without blanks', async () => {
    await insertPost(a.id, 9, { type: 'prompt', prompt: 'p', model: 'Claude Haiku 5.5' })
    await insertPost(a.id, 8, { type: 'prompt', prompt: 'p', model: 'Claude Opus 5.5' })
    await insertPost(b.id, 7, { type: 'prompt', prompt: 'p', model: 'Claude Haiku 5.5' }) // used again, most recently
    await insertPost(b.id, 6, { type: 'prompt', prompt: 'p' })
    await insertPost(b.id, 5, { type: 'prompt', prompt: 'p', model: '  ' })
    const res = await as(c)<string[]>('GET', DATA_ROUTES.models())
    expect(res.data).toEqual(['Claude Haiku 5.5', 'Claude Opus 5.5'])
    await clearContent(db())
    expect((await as(c)<string[]>('GET', DATA_ROUTES.models())).data).toEqual([])
  })
})

// SPEC §6.6 (PLAN M7.2 review): a link post's preview is read by the server from the page, through the same lookup as
// GET /link-preview, and never taken from the client, whose card could say anything.
describe('link post previews', () => {
  const PAGE = 'https://site.test/article'
  const page = (url: string, title = 'The page') => ({ url, title, siteName: 'Site', fetchedAt: '2026-12-12T10:00:00.000Z' })
  const FORGED = { url: 'https://evil.example/login', title: 'Sign in to GitHub', siteName: 'GitHub', fetchedAt: '2026-12-12T10:00:00.000Z' }
  type Stored = Post & { url: string; preview?: Record<string, unknown> }
  const loader = vi.fn<(url: string) => Promise<ReturnType<typeof page>>>()
  let previewApp: TestApp
  const make = (p: Person) => client(previewApp, p.cookie)

  beforeAll(() => {
    previewApp = createTestApp(handle.db, { linkPreview: (url) => loader(url) })
  })
  beforeEach(() => {
    loader.mockReset()
    loader.mockImplementation(async (url) => page(url))
  })

  it('stores the preview the server read, under the address as the server wrote it, fetched when the post was made', async () => {
    const res = await make(a)<Stored>('POST', DATA_ROUTES.posts(), { type: 'link', url: `${PAGE}#part` })
    expect(res.status).toBe(201)
    expect(loader).toHaveBeenCalledWith(`${PAGE}#part`)
    expect(res.data.preview).toEqual(page(`${PAGE}#part`))
    const [row] = await db().select().from(posts).where(eq(posts.id, res.data.id))
    expect((row!.body as { preview?: unknown }).preview).toEqual(page(`${PAGE}#part`))
  })

  it('ignores a preview the client made: the server\'s replaces it', async () => {
    const res = await make(a)<Stored>('POST', DATA_ROUTES.posts(), { type: 'link', url: 'https://evil.example/login', preview: FORGED })
    expect(res.status).toBe(201)
    expect(res.data.preview).toEqual(page('https://evil.example/login'))
    expect(res.data.preview).not.toMatchObject({ siteName: 'GitHub' })
  })

  it('stores no preview when the page cannot be read, even when the client sent one, and still creates the post', async () => {
    loader.mockRejectedValue(new Error('the page did not answer'))
    const res = await make(a)<Stored>('POST', DATA_ROUTES.posts(), { type: 'link', url: PAGE, preview: FORGED })
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ type: 'link', url: PAGE })
    expect(res.data.preview).toBeUndefined()
  })

  it('stores no preview when the lookup answers something a post may not hold', async () => {
    loader.mockResolvedValue({ ...page(PAGE), title: 'x'.repeat(301) })
    const res = await make(a)<Stored>('POST', DATA_ROUTES.posts(), { type: 'link', url: PAGE })
    expect(res.status).toBe(201)
    expect(res.data.preview).toBeUndefined()
  })

  it('asks for nothing for a repository, a video or another type of post, and stores no preview for them', async () => {
    const repo = await make(a)<Stored>('POST', DATA_ROUTES.posts(), { type: 'link', url: REPO.url, preview: FORGED })
    const video = await make(a)<Stored>('POST', DATA_ROUTES.posts(), { type: 'link', url: 'https://youtu.be/dQw4w9WgXcQ', preview: FORGED })
    const text = await make(b)<Stored>('POST', DATA_ROUTES.posts(), { type: 'text', caption: 'hi' })
    expect([repo.status, video.status, text.status]).toEqual([201, 201, 201])
    expect(loader).not.toHaveBeenCalled()
    expect(repo.data.preview).toBeUndefined()
    expect(video.data.preview).toBeUndefined()
  })

  it('fills a fresh preview when an edit changes the address, and drops the old one when none can be read', async () => {
    const created = await make(a)<Stored>('POST', DATA_ROUTES.posts(), { type: 'link', url: PAGE })
    loader.mockClear()
    // The same address: nothing changes, nothing is stored again.
    const same = await make(a)<Stored>('PATCH', DATA_ROUTES.post(created.data.id), { url: PAGE, caption: 'c' })
    expect(same.data.preview).toEqual(page(PAGE))
    const next = 'https://site.test/second'
    loader.mockImplementation(async (url) => page(url, 'Second page'))
    const changed = await make(a)<Stored>('PATCH', DATA_ROUTES.post(created.data.id), { url: next })
    expect(loader).toHaveBeenLastCalledWith(next)
    expect(changed.data.preview).toEqual(page(next, 'Second page'))
    loader.mockRejectedValue(new Error('down'))
    const unread = await make(a)<Stored>('PATCH', DATA_ROUTES.post(created.data.id), { url: 'https://site.test/third' })
    expect(unread.status).toBe(200)
    expect(unread.data.preview).toBeUndefined()
    expect(unread.data.url).toBe('https://site.test/third')
  })

  it('does not take a preview from an edit body, and gives a repository address no preview', async () => {
    const created = await make(a)<Stored>('POST', DATA_ROUTES.posts(), { type: 'link', url: PAGE })
    const forged = await make(a)('PATCH', DATA_ROUTES.post(created.data.id), { url: PAGE, preview: FORGED })
    expect(forged.status).toBe(400)
    const toRepo = await make(a)<Stored>('PATCH', DATA_ROUTES.post(created.data.id), { url: REPO.url })
    expect(toRepo.data.preview).toBeUndefined()
  })

  it('refuses an address over 2048 characters on create and on edit', async () => {
    const long = `https://site.test/${'a'.repeat(2100)}`
    expect((await make(a)('POST', DATA_ROUTES.posts(), { type: 'link', url: long })).status).toBe(400)
    const created = await make(a)<Stored>('POST', DATA_ROUTES.posts(), { type: 'link', url: PAGE })
    expect((await make(a)('PATCH', DATA_ROUTES.post(created.data.id), { url: long })).status).toBe(400)
  })
})

describe('mentions in captions (IM-spec §4, §5)', () => {
  const tok = (p: Person) => `<@${p.id}>`
  const handleOf = async (p: Person) => (await db().select().from(profiles).where(eq(profiles.userId, p.id)))[0]!.handle
  const mentionAlerts = (p: Person) =>
    db()
      .select()
      .from(notifications)
      .where(and(eq(notifications.recipientId, p.id), eq(notifications.type, 'mention')))
  const mentionRows = (postId: string) => db().select().from(mentions).where(and(eq(mentions.sourceType, 'post'), eq(mentions.sourceId, postId)))
  const make = (caption: string) => as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'text', caption })

  it('two mentions make two alerts and two rows; the author of the post is the actor, no commentId, not grouped', async () => {
    const res = await make(`hi ${tok(b)} and ${tok(c)}`)
    expect(res.status).toBe(201)
    expect(res.data.caption).toBe(`hi ${tok(b)} and ${tok(c)}`)
    expect((await mentionRows(res.data.id)).map((r) => r.userId).sort()).toEqual([b.id, c.id].sort())
    for (const p of [b, c]) {
      const [alert, ...rest] = await mentionAlerts(p)
      expect(rest).toHaveLength(0)
      expect(alert).toMatchObject({ actorIds: [a.id], postId: res.data.id, commentId: null, groupKey: null, readAt: null })
    }
    expect(await mentionAlerts(d)).toHaveLength(0)
  })

  it('gives the same person two tokens one row and one alert; mentioning yourself writes a row and no alert', async () => {
    const res = await make(`${tok(b)} ${tok(b)} ${tok(a)}`)
    expect((await mentionRows(res.data.id)).map((r) => r.userId).sort()).toEqual([a.id, b.id].sort())
    expect(await mentionAlerts(b)).toHaveLength(1)
    expect(await mentionAlerts(a)).toHaveLength(0)
  })

  it('creates no alert when the mentioned person turned mentions off, but still stores the mention', async () => {
    await as(b)('PATCH', DATA_ROUTES.alertPrefs(), { mention: false })
    const res = await make(`hi ${tok(b)}`)
    expect(await mentionAlerts(b)).toHaveLength(0)
    expect(await mentionRows(res.data.id)).toHaveLength(1)
    await as(b)('PATCH', DATA_ROUTES.alertPrefs(), { mention: true })
  })

  it('turns a token of a person who does not exist into plain @unknown text: no row, no alert', async () => {
    const res = await make('hi <@01ARZ3NDEKTSV4RRFFQ69G5FAV>!')
    expect(res.status).toBe(201)
    expect(res.data.caption).toBe('hi @unknown!')
    expect(await mentionRows(res.data.id)).toHaveLength(0)
    expect(await db().select().from(notifications).where(eq(notifications.type, 'mention'))).toHaveLength(0)
  })

  it('keeps the first 10 tokens of 11 and rewrites the 11th to its plain @handle, never token-shaped', async () => {
    const tokens = [b, c, d, b, c, d, b, c, d, b]
    const res = await make(`${tokens.map(tok).join(' ')} ${tok(admin)}`)
    expect(res.status).toBe(201)
    expect(res.data.caption).toBe(`${tokens.map(tok).join(' ')} @${await handleOf(admin)}`)
    expect(res.data.caption).not.toContain(tok(admin))
    expect(await mentionAlerts(admin)).toHaveLength(0)
    expect((await mentionRows(res.data.id)).map((r) => r.userId).sort()).toEqual([b.id, c.id, d.id].sort())
  })

  it('counts a mention as its @handle in the 5,000-character limit: 5,000 in, 5,002 out', async () => {
    const at = `@${await handleOf(b)}`
    const room = 5000 - Array.from(at).length
    const ok = await make('x'.repeat(room) + tok(b))
    expect(ok.status).toBe(201) // 29 + room characters stored, 5,000 shown
    const over = await make('x'.repeat(room + 2) + tok(b))
    expect(over.status).toBe(400)
    expect(over.error?.code).toBe('invalid_input')
    expect(await db().select().from(posts)).toHaveLength(1)
  })

  it('refuses a caption whose shortest possible display is already over the limit, without any lookup', async () => {
    expect((await make('x'.repeat(5001) + tok(b))).status).toBe(400)
  })

  it('an edit that adds B alerts B only; one that removes A deletes A\'s unread alert and keeps a read one', async () => {
    const created = await make(`hi ${tok(b)}`)
    const id = created.data.id
    expect(await mentionAlerts(b)).toHaveLength(1)
    const edited = await as(a)<Post>('PATCH', DATA_ROUTES.post(id), { caption: `hi ${tok(b)} and ${tok(c)}` })
    expect(edited.status).toBe(200)
    expect(await mentionAlerts(b)).toHaveLength(1) // not alerted again
    expect(await mentionAlerts(c)).toHaveLength(1)
    // B reads the alert; C does not.
    await db().update(notifications).set({ readAt: new Date() }).where(eq(notifications.recipientId, b.id))
    await as(a)('PATCH', DATA_ROUTES.post(id), { caption: 'nobody' })
    expect(await mentionAlerts(c)).toHaveLength(0) // unread: deleted
    expect(await mentionAlerts(b)).toHaveLength(1) // read: kept
    expect(await mentionRows(id)).toHaveLength(0)
  })

  it('an edit that clears the caption removes the mentions; an unknown id in an edit becomes @unknown', async () => {
    const created = await make(`hi ${tok(b)}`)
    const prompt = (await as(a)<Post>('POST', DATA_ROUTES.posts(), { type: 'prompt', prompt: 'p', caption: tok(c) })).data.id
    expect(await mentionAlerts(c)).toHaveLength(1)
    expect((await as(a)('PATCH', DATA_ROUTES.post(prompt), { caption: '' })).status).toBe(200)
    expect(await mentionRows(prompt)).toHaveLength(0)
    expect(await mentionAlerts(c)).toHaveLength(0)
    const res = await as(a)<Post>('PATCH', DATA_ROUTES.post(created.data.id), { caption: 'x <@01ARZ3NDEKTSV4RRFFQ69G5FAV>' })
    expect(res.data.caption).toBe('x @unknown')
    expect(await mentionAlerts(b)).toHaveLength(0)
  })

  it('deleting the post removes its mention rows and the rows of its comments, and its alerts; other posts keep theirs', async () => {
    const doomed = await make(`hi ${tok(b)}`)
    const kept = await make(`hi ${tok(c)}`)
    const comment = await as(d)<Comment>('POST', DATA_ROUTES.postComments(doomed.data.id), { body: `yo ${tok(b)}` })
    expect(await db().select().from(mentions)).toHaveLength(3)
    await as(a)('DELETE', DATA_ROUTES.post(doomed.data.id))
    const left = await db().select().from(mentions)
    expect(left.map((r) => r.sourceId)).toEqual([kept.data.id])
    expect(left.some((r) => r.sourceId === comment.data.id)).toBe(false)
    expect(await mentionAlerts(b)).toHaveLength(0)
    expect(await mentionAlerts(c)).toHaveLength(1)
  })
})

describe('posts with images over HTTP (PLAN IM.10, IM-spec §1)', () => {
  async function ready(p: Person): Promise<string> {
    const id = newId()
    await db().insert(media).values({ id, ownerId: p.id, kind: 'post', mime: 'image/webp', width: 40, height: 30, bytes: 1000, status: 'ready', thumb: 'unknown', isSeed: false })
    await app.blobs.put(mediaKey(id), new Uint8Array([1]), 'image/webp', 'unattached')
    return id
  }
  beforeEach(async () => {
    await db().delete(media)
    await app.blobs.delete(app.blobs.keys())
  })
  afterAll(async () => {
    await db().delete(media)
    await app.blobs.delete(app.blobs.keys())
  })

  it('creates an image post, shows it in the feed with its images and lets every member read the attached image', async () => {
    const id = await ready(a)
    const created = await as(a)<PostWire>('POST', DATA_ROUTES.posts(), { type: 'image', caption: 'Look', images: [{ mediaId: id, alt: 'A chart' }] })
    expect(created.status).toBe(201)
    expect(created.data).toMatchObject({ type: 'image', images: [{ mediaId: id, alt: 'A chart', width: 40, height: 30, mime: 'image/webp' }] })
    expect(app.blobs.stateOf(mediaKey(id))).toBe('attached')
    const page = await feed(b)
    expect(page.data.items.find((p) => p.id === created.data.id)).toMatchObject({ images: [{ mediaId: id }] })
    expect((await app.dataFetch(DATA_ROUTES.media(id), { cookie: b.cookie })).status).toBe(302)
  })

  it('answers 400 invalid_input for someone else\'s image, and never a 500 for an image that is already in use', async () => {
    const mine = await ready(a)
    expect((await as(b)('POST', DATA_ROUTES.posts(), { type: 'image', images: [{ mediaId: mine }] })).status).toBe(400)
    const first = await as(a)('POST', DATA_ROUTES.posts(), { type: 'image', images: [{ mediaId: mine }] })
    expect(first.status).toBe(201)
    const again = await as(a)('POST', DATA_ROUTES.posts(), { type: 'image', images: [{ mediaId: mine }] })
    expect(again.status).toBe(400)
    expect(again.error).toMatchObject({ code: 'invalid_input' })
  })

  it('edits the list over HTTP (remove, reorder) and refuses 0 images on an image post', async () => {
    const ids = [await ready(a), await ready(a)]
    const created = await as(a)<PostWire>('POST', DATA_ROUTES.posts(), { type: 'image', images: ids.map((mediaId) => ({ mediaId })) })
    const empty = await as(a)('PATCH', DATA_ROUTES.post(created.data.id), { images: [] })
    expect(empty.status).toBe(400)
    const edited = await as(a)<PostWire>('PATCH', DATA_ROUTES.post(created.data.id), { images: [{ mediaId: ids[1]!, alt: 'only' }] })
    expect(edited.status).toBe(200)
    expect(edited.data).toMatchObject({ images: [{ mediaId: ids[1], alt: 'only' }] })
    expect(app.blobs.keys()).toEqual([mediaKey(ids[1]!)])
  })

  it('answers a generic 500 with no internal text when the commit side fails after the tagging, and leaves no post', async () => {
    const id = await ready(a)
    const real = app.blobs.setStateTag.bind(app.blobs)
    const spy = vi.spyOn(app.blobs, 'setStateTag').mockImplementationOnce(async (keys, state) => {
      await real(keys, state)
      throw new Error('secret bucket detail')
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await as(a)('POST', DATA_ROUTES.posts(), { type: 'image', images: [{ mediaId: id }] })
    spy.mockRestore()
    expect(res.status).toBe(500)
    expect(res.error).toMatchObject({ code: 'server_error' })
    expect(res.text).not.toContain('secret')
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret bucket detail')
    log.mockRestore()
    expect(app.blobs.stateOf(mediaKey(id))).toBe('attached') // an orphan for media:orphans, never a lost image
    expect(await db().select().from(posts).where(eq(posts.authorId, a.id))).toHaveLength(0)
    expect((await db().select().from(media).where(eq(media.id, id)))[0]!.attachedAt).toBeNull()
  })

  it('removes the rows and the objects when the author deletes, and when an admin deletes', async () => {
    for (const actor of [a, admin]) {
      const id = await ready(a)
      const created = await as(a)<PostWire>('POST', DATA_ROUTES.posts(), { type: 'image', images: [{ mediaId: id }] })
      expect((await as(actor)('DELETE', DATA_ROUTES.post(created.data.id))).status).toBe(204)
      expect(await db().select().from(postImages).where(eq(postImages.mediaId, id))).toHaveLength(0)
      expect(await db().select().from(media).where(eq(media.id, id))).toHaveLength(0)
      expect(app.blobs.keys()).not.toContain(mediaKey(id))
    }
  })
})
