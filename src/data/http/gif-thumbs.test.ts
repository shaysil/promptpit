// The server settles a GIF's thumbnail only when someone asks for `?v=thumb`, and the grid loads a GIF's original, so the data
// layer asks once in a while (IM.16 follow-up, IM-spec §1). One HEAD per GIF id, then one read of the post to learn the answer.
import { QueryClient, onlineManager } from '@tanstack/react-query'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Post } from '../types'
import type { DataLayer } from '../repos'
import { data, page, post, server, sessionHandlers } from './test-server'
import { keys } from './keys'
import { createHttpDataLayer } from './layer'
import type { HttpSession } from './session'

const realSetTimeout = globalThis.setTimeout
const NOW = new Date('2026-06-01T12:00:00.000Z')
const MIN = 60_000

const gif = (mediaId: string, thumbReady = false) => ({ mediaId, width: 64, height: 64, mime: 'image/gif', thumbReady })
const webp = (mediaId: string, thumbReady = false) => ({ mediaId, width: 800, height: 600, mime: 'image/webp', thumbReady })
const imagePost = (id: string, images: unknown[], createdAt = new Date(NOW.getTime() - 5_000).toISOString(), editedAt?: string) =>
  ({ ...post(id, { type: 'image' } as Partial<Post>), createdAt, ...(editedAt ? { editedAt } : {}), images }) as unknown as Post

let queryClient: QueryClient
let layer: DataLayer
/** Media ids asked for, with the variant, one entry per HEAD. */
let heads: string[]
/** Reads of one post, by post id. */
let reads: string[]
/** What `GET /posts/:id` answers: the post's images, changed by a test to say a thumbnail is ready. */
let stored: Record<string, unknown[]>
let createdAt: Record<string, string>
let editedAt: Record<string, string>

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(NOW)
  queryClient = new QueryClient()
  layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  heads = []
  vi.spyOn(globalThis, 'fetch')
  reads = []
  stored = {}
  createdAt = {}
  editedAt = {}
  server.use(
    ...sessionHandlers(),
    http.head('*/api/data/media/:id', ({ request, params }) => {
      heads.push(`${String(params.id)}${new URL(request.url).search}`)
      return new HttpResponse(null, { status: 302, headers: { Location: 'https://bucket.test/signed' } })
    }),
    http.get('*/api/data/posts/:id', ({ params }) => {
      const id = String(params.id)
      reads.push(id)
      if (!stored[id]) return HttpResponse.json({ error: { code: 'not_found', message: 'nf' } }, { status: 404 })
      return data({ ...imagePost(id, stored[id], createdAt[id], editedAt[id]), latestLiker: {} } as never)
    }),
  )
})
afterEach(() => {
  server.resetHandlers()
  vi.restoreAllMocks()
  vi.useRealTimers()
  onlineManager.setOnline(true)
})

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** Advances 1 s at a time and lets the real network of the test server answer in between, so a look takes no fake time. */
async function tick(ms: number) {
  for (let spent = 0; spent < ms; spent += 1_000) {
    await vi.advanceTimersByTimeAsync(1_000)
    await new Promise((resolve) => realSetTimeout(resolve, 4))
  }
}

function serve(id: string, images: unknown[], created?: string, edited?: string) {
  stored[id] = images
  if (created) createdAt[id] = created
  if (edited) editedAt[id] = edited
  return imagePost(id, images, created, edited)
}

describe('GIF thumbnails are asked for (IM.16 follow-up)', () => {
  it('sends one HEAD to ?v=thumb for a GIF without a ready thumbnail, a few seconds after the post arrives', async () => {
    const p = serve('p1', [gif('g1')])
    server.use(http.get('*/api/data/feed', () => data(page([p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    expect(heads).toEqual([])
    await wait(5_000)
    expect(heads).toEqual(['g1?v=thumb'])
    const sent = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'HEAD')
    expect(sent.map(([, init]) => [init?.redirect, init?.cache])).toEqual([['manual', 'no-store']])
  })

  it('asks for a single post too', async () => {
    serve('p1', [gif('g1')])
    await layer.posts.get('p1')
    await wait(5_000)
    expect(heads).toEqual(['g1?v=thumb'])
  })

  it('asks once for each GIF id whatever number of pages and posts carry it', async () => {
    const p = serve('p1', [gif('g1'), gif('g2')])
    server.use(http.get('*/api/data/feed', () => data(page([p, p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await layer.posts.get('p1')
    await wait(5_000)
    expect(heads.sort()).toEqual(['g1?v=thumb', 'g2?v=thumb'])
  })

  it('sends nothing for a still image, a GIF with a ready thumbnail or a post without images', async () => {
    const posts = [serve('a', [webp('w1')]), serve('b', [gif('g1', true)]), post('c')]
    server.use(http.get('*/api/data/feed', () => data(page(posts) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await wait(10 * MIN)
    expect(heads).toEqual([])
    expect(reads).toEqual([])
  })

  it('reads the post after the HEAD and, when the thumbnail is ready, sets thumbReady in every cached copy and stops', async () => {
    const p = serve('p1', [webp('w1', true), gif('g1')])
    queryClient.setQueryData(keys.post('p1'), p)
    const pages = { pages: [{ items: [p], hasMore: false, nextCursor: null }], pageParams: [null] }
    queryClient.setQueryData(keys.feed('everyone', {} as never), pages)
    queryClient.setQueryData(keys.userPosts('u1'), pages)
    queryClient.setQueryData(keys.userProjects('u1'), [p])
    server.use(http.get('*/api/data/feed', () => data(page([p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)

    await wait(5_000)
    expect(reads).toEqual(['p1']) // not ready yet: nothing changes
    expect(queryClient.getQueryData<Post & { images: { thumbReady: boolean }[] }>(keys.post('p1'))!.images[1]!.thumbReady).toBe(false)

    stored.p1 = [webp('w1', true), gif('g1', true)]
    await wait(2 * MIN)
    const ready = (value: unknown) => (value as { images: { thumbReady: boolean }[] }).images.map((i) => i.thumbReady)
    expect(ready(queryClient.getQueryData(keys.post('p1')))).toEqual([true, true])
    const feed = queryClient.getQueryData<{ pages: { items: unknown[] }[] }>(keys.feed('everyone', {} as never))!
    expect(ready(feed.pages[0]!.items[0])).toEqual([true, true])
    const profile = queryClient.getQueryData<{ pages: { items: unknown[] }[] }>(keys.userPosts('u1'))!
    expect(ready(profile.pages[0]!.items[0])).toEqual([true, true])
    expect(ready(queryClient.getQueryData<unknown[]>(keys.userProjects('u1'))![0])).toEqual([true, true])

    const before = heads.length
    await wait(10 * MIN)
    expect(heads).toHaveLength(before) // done
  })

  it('looks at 3 s, 23 s, then a minute and a second apart (the server throttles to one look a minute per id)', async () => {
    const p = serve('p1', [gif('g1')])
    server.use(http.get('*/api/data/feed', () => data(page([p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await tick(2_000)
    expect(heads).toHaveLength(0)
    await tick(3_000) // 5 s
    expect(heads).toHaveLength(1)
    await tick(20_000) // 25 s
    expect(heads).toHaveLength(2)
    await tick(55_000) // 80 s
    expect(heads).toHaveLength(2)
    await tick(8_000) // 88 s: the third look is at 84 s
    expect(heads).toHaveLength(3)
    await tick(55_000) // 143 s
    expect(heads).toHaveLength(3)
    await tick(10_000) // 153 s: the fourth look is at 145 s
    expect(heads).toHaveLength(4)
  })

  it('stops after the server must have settled it: two looks for a post older than five minutes', async () => {
    const old = new Date(NOW.getTime() - 30 * MIN).toISOString()
    const p = serve('p1', [gif('g1')], old)
    server.use(http.get('*/api/data/feed', () => data(page([p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await tick(2 * MIN)
    expect(heads).toEqual(['g1?v=thumb', 'g1?v=thumb']) // two, in case the device clock is wrong
    expect(reads).toEqual(['p1', 'p1'])
    await tick(10 * MIN)
    expect(heads).toHaveLength(2)
  })

  it('counts the last edit, not only the creation: images can be added when the author edits', async () => {
    const old = new Date(NOW.getTime() - 30 * MIN).toISOString()
    const edited = new Date(NOW.getTime() - 10_000).toISOString()
    const p = serve('p1', [gif('g1')], old, edited)
    server.use(http.get('*/api/data/feed', () => data(page([p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await tick(3 * MIN)
    expect(heads.length).toBeGreaterThan(2)
  })

  it('stops at the latest six minutes after it first saw the GIF', async () => {
    const p = serve('p1', [gif('g1')])
    // A clock that says the post is always new, so only the time limit can stop it.
    server.use(http.get('*/api/data/feed', () => data(page([{ ...p, createdAt: 'not a date' }]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await wait(7 * MIN)
    const settled = heads.length
    expect(settled).toBeGreaterThan(0)
    await wait(20 * MIN)
    expect(heads).toHaveLength(settled)
  })

  it('stops when the post is gone', async () => {
    const p = serve('p1', [gif('g1')])
    server.use(http.get('*/api/data/feed', () => data(page([p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    delete stored.p1
    await wait(10 * MIN)
    expect(heads).toEqual(['g1?v=thumb'])
  })

  it('keeps going after a failed HEAD', async () => {
    const p = serve('p1', [gif('g1')])
    let calls = 0
    server.use(
      http.head('*/api/data/media/:id', () => {
        calls += 1
        return calls === 1 ? HttpResponse.error() : new HttpResponse(null, { status: 302, headers: { Location: 'https://bucket.test/x' } })
      }),
      http.get('*/api/data/feed', () => data(page([p]) as never)),
    )
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await wait(3 * MIN)
    expect(calls).toBeGreaterThanOrEqual(2)
  })

  it('sends nothing while the device is offline', async () => {
    const p = serve('p1', [gif('g1')])
    server.use(http.get('*/api/data/feed', () => data(page([p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    onlineManager.setOnline(false)
    await wait(30_000)
    expect(heads).toEqual([])
    expect(reads).toEqual([]) // no post read either
  })

  it('stops at a sign-out, with no request after it, and the next session can watch the id again', async () => {
    const p = serve('p1', [gif('g1')])
    server.use(http.get('*/api/data/feed', () => data(page([p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await (layer.session as HttpSession).switched() // someone else signs in: the epoch changes
    await tick(10 * MIN)
    expect(heads).toEqual([])
    expect(reads).toEqual([])

    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    await tick(5_000)
    expect(heads).toEqual(['g1?v=thumb'])
  })

  it('marks every GIF of a post the read shows ready and stops their watchers', async () => {
    const p = serve('p1', [gif('g1'), gif('g2')])
    queryClient.setQueryData(keys.post('p1'), p)
    server.use(http.get('*/api/data/feed', () => data(page([p]) as never)))
    await layer.posts.feed('me', { tab: 'everyone', filter: {} } as never)
    stored.p1 = [gif('g1', true), gif('g2', true)]
    await tick(5_000)
    const ready = (queryClient.getQueryData(keys.post('p1')) as { images: { thumbReady: boolean }[] }).images.map((i) => i.thumbReady)
    expect(ready).toEqual([true, true])
    const before = heads.length
    await tick(3 * MIN)
    expect(heads).toHaveLength(before)
  })

  it('uses the injected fetch for the HEAD, like the other requests of the layer', async () => {
    const injected = vi.fn((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init))
    layer = createHttpDataLayer({ queryClient, demoEnabled: false, fetch: injected as typeof fetch })
    serve('p1', [gif('g1')])
    await layer.posts.get('p1')
    vi.mocked(fetch).mockClear()
    await tick(5_000)
    expect(injected.mock.calls.filter(([, init]) => init?.method === 'HEAD')).toHaveLength(1)
    expect(heads).toEqual(['g1?v=thumb'])
  })
})
