import { QueryClient, QueryClientProvider, focusManager, onlineManager } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { COMMENT, INFO, ME, OTHER, data, failure, page, post, record, server, sessionHandlers, type Seen } from './http/test-server'
import {
  mergeFeedHead,
  poll,
  POLL_MS,
  useConnectionState,
  useLive,
  useAccounts,
  useComments,
  useConnectedProviders,
  useFeed,
  useMediaCohort,
  useMediaUsage,
  useHasLiked,
  useLatestLiker,
  usePost,
  useSession,
  useSocialProviders,
  useUnreadCount,
  useUser,
  useUserByHandle,
  usePrefetchFeed,
} from './hooks'
import { createHttpDataLayer } from './http/layer'
import { DataProvider } from './provider'
import type { ConnectionState, Realtime } from './realtime'
import type { DataLayer } from './repos'

let queryClient: QueryClient
let layer: DataLayer
let seen: Seen[]

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  layer = createHttpDataLayer({ queryClient })
  server.use(...sessionHandlers())
  seen = record()
})
afterEach(() => {
  vi.useRealTimers()
  queryClient.clear()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <DataProvider layer={layer}>{children}</DataProvider>
  </QueryClientProvider>
)
const render = <T,>(hook: () => T) => renderHook(hook, { wrapper })
const count = (method: string, path: string) => seen.filter((s) => s.method === method && s.path.startsWith(path)).length
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const wire = (value: unknown) => data(value as never)

describe('feed', () => {
  it('pages, and primes liked state, latest comments and the latest liker', async () => {
    server.use(
      http.get('*/api/data/feed', ({ request }) =>
        new URL(request.url).searchParams.has('before')
          ? wire(page([post('p0', { createdAt: '2026-01-01T00:00:00.000Z' })]))
          : wire(
              page([post('p1', { likeCount: 1, commentCount: 1 })], {
                hasMore: true,
                nextCursor: 'cur',
                likedIds: ['p1'],
                latestComments: { p1: [COMMENT] },
                latestLiker: { p1: OTHER },
              }),
            ),
      ),
    )
    const { result } = render(() => ({ feed: useFeed('everyone', 'all') }))
    await waitFor(() => expect(result.current.feed.status).toBe('ready'))
    expect(result.current.feed.hasMore).toBe(true)

    const card = render(() => ({
      liked: useHasLiked('p1'),
      comments: useComments('p1', 2),
      liker: useLatestLiker('p1'),
    }))
    await waitFor(() => expect(card.result.current.liked).toBe(true))
    expect(card.result.current.comments.data).toEqual([COMMENT])
    expect(card.result.current.liker?.id).toBe('u2')
    expect(count('GET', '/api/data/posts/')).toBe(0)

    act(() => result.current.feed.loadMore())
    await waitFor(() => expect(result.current.feed.data?.map((p) => p.id)).toEqual(['p1', 'p0']))
    expect(result.current.feed.hasMore).toBe(false)
  })

  it('shows a new post after posts.create without a manual refetch', async () => {
    const items = [post('p1')]
    server.use(
      http.get('*/api/data/feed', () => wire(page(items))),
      http.post('*/api/data/posts', () => {
        items.unshift(post('p2', { createdAt: '2026-01-05T00:00:00.000Z' }))
        return wire(items[0])
      }),
    )
    const { result } = render(() => useFeed('everyone', 'all'))
    await waitFor(() => expect(result.current.data).toHaveLength(1))
    await act(() => layer.posts.create('me', { type: 'text', caption: 'p2' }))
    await waitFor(() => expect(result.current.data?.map((p) => p.id)).toEqual(['p2', 'p1']))
  })

  it('polls the first page every 30 s while visible', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const items = [post('p1')]
    server.use(http.get('*/api/data/feed', () => wire(page(items))))
    const { result } = render(() => useFeed('everyone', 'all'))
    await waitFor(() => expect(result.current.data).toHaveLength(1))
    items.unshift(post('p2', { createdAt: '2026-01-05T00:00:00.000Z' }))
    await tick(30_000)
    await waitFor(() => expect(result.current.data?.map((p) => p.id)).toEqual(['p2', 'p1']))
    expect(count('GET', '/api/data/feed')).toBe(2)
  })

  it('merging a polled head keeps older rows and drops deleted ones', () => {
    const at = (n: number) => post(`p${n}`, { createdAt: `2026-01-0${n}T00:00:00.000Z` })
    const cached = { pages: [{ items: [at(4), at(3), at(2)], hasMore: true, nextCursor: 'c' }], pageParams: [undefined] }
    const merged = mergeFeedHead(cached, { items: [at(5), at(4)], hasMore: true, nextCursor: 'n' })
    expect(merged.pages[0]!.items.map((p) => p.id)).toEqual(['p5', 'p4', 'p3', 'p2'])
    expect(merged.pages[0]!.nextCursor).toBe('c')
    const gone = mergeFeedHead(cached, { items: [at(4), at(2)], hasMore: false, nextCursor: null })
    expect(gone.pages[0]!.items.map((p) => p.id)).toEqual(['p4', 'p2'])
    const jumped = mergeFeedHead(cached, { items: [at(9), at(8)], hasMore: true, nextCursor: 'n' })
    expect(jumped.pages).toHaveLength(1)
    expect(jumped.pages[0]!.items.map((p) => p.id)).toEqual(['p9', 'p8'])
  })

  const NEWER = '2026-01-05T00:00:00.000Z'

  it.each<[string, string[], () => Promise<unknown>, string[]]>([
    ['create keeps the new post', ['p1'], () => layer.posts.create('me', { type: 'text', caption: 'p2' }), ['p2', 'p1']],
    ['remove does not bring the post back', ['p2', 'p1'], () => layer.posts.remove('me', 'p2'), ['p1']],
  ])('a poll started before a write: %s', async (_name, before, write, after) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const make = (id: string) => post(id, id === 'p2' ? { createdAt: NEWER } : {})
    let items = before.map(make)
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    let reads = 0
    server.use(
      http.get('*/api/data/feed', async () => {
        const snapshot = page(items)
        if (++reads === 2) await gate // the poll
        return wire(snapshot)
      }),
      http.post('*/api/data/posts', () => {
        items = after.map(make)
        return wire(items[0])
      }),
      http.delete('*/api/data/posts/p2', () => {
        items = after.map(make)
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { result } = render(() => useFeed('everyone', 'all'))
    await waitFor(() => expect(result.current.data?.map((p) => p.id)).toEqual(before))
    await tick(30_000)
    await waitFor(() => expect(reads).toBe(2))
    await act(async () => void (await write()))
    await waitFor(() => expect(result.current.data?.map((p) => p.id)).toEqual(after))
    await act(async () => release())
    await tick(100)
    expect(result.current.data?.map((p) => p.id)).toEqual(after)
  })

  it('primes the authors from the page, so reading one needs no request', async () => {
    server.use(http.get('*/api/data/feed', () => wire(page([post('p1', { authorId: 'u2' })], { authors: { u2: OTHER } }))))
    const { result } = render(() => {
      const feed = useFeed('everyone', 'all')
      return { feed, author: useUser(feed.data?.[0]?.authorId) }
    })
    await waitFor(() => expect(result.current.author.data).toEqual(OTHER))
    expect(count('GET', '/api/data/users')).toBe(0)
  })

  it('reports a failed next page, keeps what is shown, and clears when the page loads', async () => {
    let fails = true
    server.use(
      http.get('*/api/data/feed', ({ request }) => {
        if (!new URL(request.url).searchParams.has('before')) {
          return wire(page([post('p1')], { hasMore: true, nextCursor: 'cur' }))
        }
        return fails ? failure(400, 'invalid') : wire(page([post('p0', { createdAt: '2026-01-01T00:00:00.000Z' })]))
      }),
    )
    const { result } = render(() => useFeed('everyone', 'all'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.loadMoreError).toBe(false)
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.loadMoreError).toBe(true))
    expect(result.current).toMatchObject({ status: 'ready', hasMore: true, loadingMore: false })
    fails = false
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.data?.map((p) => p.id)).toEqual(['p1', 'p0']))
    expect(result.current.loadMoreError).toBe(false)
  })

  it('merging a polled head drops a post deleted from the overlap', () => {
    const at = (n: number) => post(`p${n}`, { createdAt: `2026-01-0${n}T00:00:00.000Z` })
    const cached = { pages: [{ items: [at(4), at(3), at(2)], hasMore: true, nextCursor: 'c' }], pageParams: [undefined] }
    const merged = mergeFeedHead(cached, { items: [at(5), at(3)], hasMore: true, nextCursor: 'n' })
    expect(merged.pages[0]!.items.map((p) => p.id)).toEqual(['p5', 'p3', 'p2'])
  })

  it('offline: status offline and no data, even when something was cached', async () => {
    server.use(http.get('*/api/data/feed', () => wire(page([post('p1')]))))
    const { result } = render(() => useFeed('everyone', 'all'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => onlineManager.setOnline(false))
    await waitFor(() => expect(result.current.status).toBe('offline'))
    expect(result.current.data).toBeUndefined()
  })
})

describe('cold start (Review focus 8)', () => {
  it('a read answering 503 once ends ready', async () => {
    let calls = 0
    server.use(
      http.get('*/api/data/feed', () => (calls++ === 0 ? failure(503, 'server_error') : wire(page([post('p1')])))),
    )
    const { result } = render(() => useFeed('everyone', 'all'))
    await waitFor(() => expect(result.current.status).toBe('ready'), { timeout: 4000 })
    expect(calls).toBe(2)
  })

  it('a read that never answers times out at 15 s and is retried once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    server.use(
      http.get('*/api/data/feed', async () => {
        await delay('infinite')
        return HttpResponse.json({})
      }),
    )
    const { result } = render(() => useFeed('everyone', 'all'))
    await waitFor(() => expect(count('GET', '/api/data/feed')).toBe(1))
    await tick(14_000)
    expect(result.current.status).toBe('loading')
    await tick(2_500)
    await waitFor(() => expect(count('GET', '/api/data/feed')).toBe(2))
    await tick(15_000)
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.error).toMatchObject({ code: 'server', reason: 'timeout' })
    expect(count('GET', '/api/data/feed')).toBe(2)
  })

  it('a 404 read is not retried', async () => {
    server.use(http.get('*/api/data/posts/nope', () => failure(404, 'not_found')))
    const { result } = render(() => usePost('nope'))
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.error?.code).toBe('not_found')
    expect(count('GET', '/api/data/posts/nope')).toBe(1)
  })
})

describe('session expiry (Review focus 3)', () => {
  it('a 401 on posts.create ends the session and tells subscribers', async () => {
    server.use(http.post('*/api/data/posts', () => failure(401, 'unauthenticated')))
    const listener = vi.fn()
    layer.session.subscribe(listener)
    const { result } = render(() => useSession())
    await waitFor(() => expect(result.current.data?.user.id).toBe('me'))
    await act(async () => {
      await expect(layer.posts.create('me', { type: 'text', caption: 'x' })).rejects.toMatchObject({
        code: 'unauthenticated',
      })
    })
    await waitFor(() => expect(result.current.data).toBeNull())
    expect(listener).toHaveBeenCalled()
  })

  it('a 401 on a read empties the data and does not loop', async () => {
    server.use(http.get('*/api/data/feed', () => failure(401, 'unauthenticated')))
    const { result } = render(() => ({ session: useSession(), feed: useFeed('everyone', 'all') }))
    await waitFor(() => expect(result.current.session.data).toBeNull())
    await delay(100)
    expect(count('GET', '/api/data/feed')).toBe(1)
    expect(result.current.feed.data).toBeUndefined()
  })
})

describe('the person changes', () => {
  it('signed out: data hooks do not report what is cached as ready', async () => {
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(null)))
    const { result } = render(() => ({ session: useSession(), post: usePost('p1'), liked: useHasLiked('p1') }))
    await waitFor(() => expect(result.current.session.data).toBeNull())
    await act(async () => {
      queryClient.setQueryData(['post', 'p1'], post('p1'))
      queryClient.setQueryData(['hasLiked', 'p1'], 'like')
      await delay(20)
    })
    expect(result.current.post.status).toBe('loading')
    expect(result.current.post.data).toBeUndefined()
    expect(result.current.liked).toBeUndefined()
  })

  it('mounted hooks swap to the new person, never showing the previous data', async () => {
    let who = 'me'
    server.use(
      http.get('*/api/data/me', () => wire(who === 'me' ? INFO : { ...INFO, user: OTHER })),
      http.get('*/api/data/feed', () => wire(page([post(who === 'me' ? 'p1' : 'p9')]))),
    )
    const shown: string[] = []
    const { result } = render(() => {
      const session = useSession()
      const feed = useFeed('everyone', 'all')
      if (session.data && feed.data) shown.push(`${session.data.user.id}:${feed.data.map((p) => p.id).join()}`)
      return { session, feed }
    })
    await waitFor(() => expect(result.current.feed.data?.map((p) => p.id)).toEqual(['p1']))
    who = 'u2'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 31_000)
    act(() => result.current.session.refetch())
    await waitFor(() => expect(result.current.feed.data?.map((p) => p.id)).toEqual(['p9']))
    expect(shown).not.toContain('u2:p1')
  })
})

describe('likes', () => {
  it('flips before the PUT resolves and rolls back on a 500', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get('*/api/data/posts/p1', () => wire({ ...post('p1', { likeCount: 3 }), latestLiker: {} })),
      http.get('*/api/data/posts/p1/like', () => data({ liked: false })),
      http.put('*/api/data/posts/p1/like', async () => {
        await gate
        return failure(500, 'server_error')
      }),
    )
    const { result } = render(() => ({ liked: useHasLiked('p1'), post: usePost('p1') }))
    await waitFor(() => expect(result.current.liked).toBe(false))
    await waitFor(() => expect(result.current.post.status).toBe('ready'))
    let toggled!: Promise<unknown>
    act(() => {
      toggled = layer.likes.toggle('me', 'p1').catch((error: unknown) => error)
    })
    await waitFor(() => expect(result.current.liked).toBe(true))
    expect(result.current.post.data?.likeCount).toBe(4)
    await act(async () => {
      release()
      expect(await toggled).toMatchObject({ code: 'server' })
    })
    await waitFor(() => expect(result.current.liked).toBe(false))
    expect(result.current.post.data?.likeCount).toBe(3)
    expect(count('PUT', '/api/data/posts/p1/like')).toBe(1)
  })
})

describe('polling and lookups', () => {
  it('useUnreadCount refetches at 30 s while visible and not while hidden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let unread = 1
    server.use(http.get('*/api/data/notifications/unread-count', () => data({ count: unread })))
    const { result } = render(() => useUnreadCount())
    await waitFor(() => expect(result.current).toBe(1))
    unread = 2
    await tick(30_000)
    await waitFor(() => expect(result.current).toBe(2))

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => void window.dispatchEvent(new Event('visibilitychange')))
    const before = count('GET', '/api/data/notifications/unread-count')
    await tick(90_000)
    expect(count('GET', '/api/data/notifications/unread-count')).toBe(before)
    visibility.mockRestore()
  })

  describe('with the live socket', () => {
    function fakeRealtime(initial: ConnectionState) {
      let state = initial
      const listeners = new Set<() => void>()
      const rt: Realtime = {
        start() {},
        stop() {},
        state: () => state,
        subscribe(fn) {
          listeners.add(fn)
          return () => void listeners.delete(fn)
        },
        sendTyping() {},
        onOpen: () => () => {},
      }
      return {
        rt,
        set(next: ConnectionState) {
          act(() => {
            state = next
            for (const fn of [...listeners]) fn()
          })
        },
      }
    }
    const withSocket = (rt: Realtime) => ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={layer} realtime={rt}>
          {children}
        </DataProvider>
      </QueryClientProvider>
    )
    const reads = () => count('GET', '/api/data/notifications/unread-count')

    it('polling is off while the socket is open and back within one interval when it drops', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      server.use(http.get('*/api/data/notifications/unread-count', () => data({ count: 1 })))
      const socket = fakeRealtime('open')
      const { result } = renderHook(() => ({ unread: useUnreadCount(), live: useLive(), state: useConnectionState() }), {
        wrapper: withSocket(socket.rt),
      })
      await waitFor(() => expect(result.current.unread).toBe(1))
      expect(result.current.live).toBe(true)
      const first = reads()
      await tick(5 * POLL_MS)
      expect(reads()).toBe(first)

      socket.set('reconnecting')
      expect(result.current.live).toBe(false)
      expect(result.current.state).toBe('reconnecting')
      await tick(POLL_MS)
      await waitFor(() => expect(reads()).toBeGreaterThan(first))

      // Open again: polling stops.
      socket.set('open')
      const again = reads()
      await tick(5 * POLL_MS)
      expect(reads()).toBe(again)
    })

    it('polls as before with no socket', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      server.use(http.get('*/api/data/notifications/unread-count', () => data({ count: 1 })))
      const { result } = renderHook(() => ({ unread: useUnreadCount(), live: useLive(), state: useConnectionState() }), { wrapper })
      await waitFor(() => expect(result.current.unread).toBe(1))
      expect(result.current.live).toBe(false)
      expect(result.current.state).toBe('closed')
      const first = reads()
      await tick(POLL_MS)
      await waitFor(() => expect(reads()).toBeGreaterThan(first))
    })

    it('poll(live) sets the interval only while the socket is down', () => {
      expect(poll(false)).toMatchObject({ refetchInterval: POLL_MS })
      expect(poll(true)).toMatchObject({ refetchInterval: false })
    })
  })

  it('useUserByHandle gives null for nobody', async () => {
    server.use(http.get('*/api/data/users/by-handle/ghost', () => failure(404, 'not_found')))
    const { result } = render(() => useUserByHandle('ghost'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.data).toBeNull()
  })
})

describe('sign-in providers', () => {
  const providers = () => HttpResponse.json({ providers: ['github'] })

  it('are read while signed out, and kept when someone signs in', async () => {
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(null)),
      http.get('*/api/auth/providers', providers),
      http.post('*/api/auth/sign-in/email', () => HttpResponse.json({ user: { id: 'me' } })),
    )
    const { result, rerender } = render(() => useSocialProviders())
    await waitFor(() => expect(result.current.data).toEqual(['github']))
    await act(() => layer.session.signIn('m@x.test', 'password1'))
    rerender()
    expect(result.current).toMatchObject({ status: 'ready', data: ['github'] })
    expect(count('GET', '/api/auth/providers')).toBe(1)
  })

  // The list is the server's setup, not anyone's data, and its buttons must not leave and come back above a form.
  it('offline: a list already read stays', async () => {
    server.use(http.get('*/api/auth/providers', providers))
    const { result } = render(() => useSocialProviders())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => onlineManager.setOnline(false))
    await delay(20)
    expect(result.current).toMatchObject({ status: 'ready', data: ['github'] })
  })

  it('offline before it was read: offline, and reconnecting asks for nothing', async () => {
    server.use(http.get('*/api/auth/providers', providers))
    act(() => onlineManager.setOnline(false))
    const { result } = render(() => useSocialProviders())
    await waitFor(() => expect(result.current.status).toBe('offline'))
    expect(result.current.data).toBeUndefined()
    act(() => onlineManager.setOnline(true))
    await delay(20)
    expect(result.current.status).toBe('error')
    expect(count('GET', '/api/auth/providers')).toBe(0)
  })

  it('after a failure only refetch asks again, and it never reads as loading', async () => {
    let answer!: () => void
    const gate = new Promise<void>((resolve) => (answer = resolve))
    server.use(
      http.get('*/api/auth/providers', async () => {
        await gate
        return providers()
      }),
    )
    server.use(http.get('*/api/auth/providers', () => failure(404, 'not_found'), { once: true }))
    const { result } = render(() => useSocialProviders())
    await waitFor(() => expect(result.current.status).toBe('error'))

    act(() => focusManager.setFocused(false))
    act(() => focusManager.setFocused(true))
    act(() => onlineManager.setOnline(false))
    act(() => onlineManager.setOnline(true))
    const second = render(() => useSocialProviders())
    await delay(20)
    expect(second.result.current.status).toBe('error')
    expect(count('GET', '/api/auth/providers')).toBe(1)

    act(() => result.current.refetch())
    await waitFor(() => expect(count('GET', '/api/auth/providers')).toBe(2))
    expect(result.current).toMatchObject({ status: 'error', data: undefined })
    answer()
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', data: ['github'] }))
  })

  it('the connected ones are read once signed in', async () => {
    server.use(http.get('*/api/auth/list-accounts', () => HttpResponse.json([{ providerId: 'github' }])))
    const { result } = render(() => useConnectedProviders())
    await waitFor(() => expect(result.current.data).toEqual(['github']))
  })

  it('signed out, the connected ones are not asked for', async () => {
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(null)))
    const { result } = render(() => ({ session: useSession(), connected: useConnectedProviders() }))
    await waitFor(() => expect(result.current.session.data).toBeNull())
    await delay(20)
    expect(result.current.connected.data).toBeUndefined()
    expect(count('GET', '/api/auth/list-accounts')).toBe(0)
  })
})

describe('accounts', () => {
  const row = { userId: 'u2', displayName: 'Omar', handle: 'omar', email: 'o@x.test', createdAt: '2026-01-01T00:00:00.000Z', hasPassword: true, blocked: false }

  it('an admin sees a block and a password reset without a manual refetch', async () => {
    let current = row
    server.use(
      http.get('*/api/data/me', () => wire({ ...INFO, user: { ...ME, role: 'admin' } })),
      http.get('*/api/data/admin/accounts', () => wire([current])),
      http.post('*/api/data/admin/accounts/u2/block', () => {
        current = { ...row, blocked: true }
        return new HttpResponse(null, { status: 204 })
      }),
      http.post('*/api/data/admin/accounts/u2/password', () => new HttpResponse(null, { status: 204 })),
    )
    const { result } = render(() => useAccounts())
    await waitFor(() => expect(result.current.data).toEqual([row]))
    await act(() => layer.admin.setBlocked('u2', true))
    await waitFor(() => expect(result.current.data?.[0]?.blocked).toBe(true))
    await act(() => layer.admin.setPassword('u2', 'password1'))
    await waitFor(() => expect(count('GET', '/api/data/admin/accounts')).toBe(3))
  })

  it('a member makes no accounts request', async () => {
    const { result } = render(() => ({ session: useSession(), accounts: useAccounts() }))
    await waitFor(() => expect(result.current.session.data?.user.id).toBe('me'))
    await delay(20)
    expect(result.current.accounts.data).toBeUndefined()
    expect(count('GET', '/api/data/admin/accounts')).toBe(0)
  })
})

describe('usePrefetchFeed (SPEC §10.2)', () => {
  const FEED = '/api/data/feed'
  afterEach(() => localStorage.clear())

  it('asks for the first page while the session is still being read, and the feed then finds it cached', async () => {
    localStorage.setItem('pp.signedIn', 'me')
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get('*/api/auth/get-session', async () => {
        await gate
        return HttpResponse.json({ user: { id: 'me' }, session: {} })
      }),
      http.get(`*${FEED}`, () => data(page([post('p1')], { authors: { me: ME } }) as never)),
    )
    renderHook(() => usePrefetchFeed('everyone', 'all'), { wrapper })
    await waitFor(() => expect(seen.some((s) => s.path.startsWith(FEED))).toBe(true))
    expect(seen.map((s) => s.path)).not.toContain('/api/data/me')
    const { result } = renderHook(() => ({ session: useSession(), feed: useFeed('everyone', 'all') }), { wrapper })
    expect(result.current.feed.status).toBe('loading') // Behind the session: nothing shows before it is known.
    release()
    await waitFor(() => expect(result.current.feed.status).toBe('ready'))
    expect(result.current.feed.data?.map((p) => p.id)).toEqual(['p1'])
    expect(seen.filter((s) => s.path.startsWith(FEED))).toHaveLength(1)
  })

  it('does nothing on a device with no signed-in member', async () => {
    renderHook(() => usePrefetchFeed('everyone', 'all'), { wrapper })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(seen).toEqual([])
  })
})

describe('useMediaCohort', () => {
  const cohort = { usedBytes: 10, cap: 4096, uploadsThisMonth: 7, uploadsCap: 400 }

  it('is read for an admin only; a member makes no request', async () => {
    server.use(http.get('*/api/data/media/cohort', () => wire(cohort)))
    const member = render(() => ({ session: useSession(), cohort: useMediaCohort() }))
    await waitFor(() => expect(member.result.current.session.data?.user.id).toBe('me'))
    await delay(20)
    expect(member.result.current.cohort.data).toBeUndefined()
    expect(count('GET', '/api/data/media/cohort')).toBe(0)
  })

  it('gives an admin the totals', async () => {
    server.use(
      http.get('*/api/data/me', () => wire({ ...INFO, user: { ...ME, role: 'admin' } })),
      http.get('*/api/data/media/cohort', () => wire(cohort)),
    )
    const { result } = render(() => useMediaCohort())
    await waitFor(() => expect(result.current.data).toEqual(cohort))
  })
})

describe('useMediaUsage', () => {
  it('reads GET /media/usage for the signed-in person and refreshes after an upload is removed', async () => {
    let used = 100
    server.use(http.get('*/api/data/media/usage', () => wire({ usedBytes: used, quota: 41943040 })))
    server.use(http.delete('*/api/data/media/:id', () => wire({ ok: true })))
    const { result } = render(() => useMediaUsage())
    await waitFor(() => expect(result.current.data).toEqual({ usedBytes: 100, quota: 41943040 }))
    used = 0
    await act(() => layer.media.remove('m1'))
    await waitFor(() => expect(result.current.data?.usedBytes).toBe(0))
  })

  it('is offline with no data when the browser is offline', async () => {
    onlineManager.setOnline(false)
    const { result } = render(() => useMediaUsage())
    await waitFor(() => expect(result.current.status).toBe('offline'))
    expect(result.current.data).toBeUndefined()
  })
})
