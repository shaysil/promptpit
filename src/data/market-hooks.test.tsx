// The market hooks (PLAN MK.8): the paged search that keeps each card once, the listing, the optimistic callbacks, and the use
// call that never shows an error.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ListingWire, MarketCardWire } from '@shared/market-api.ts'
import { OTHER, data, empty, failure, post, record, server, sessionHandlers, type Seen } from './http/test-server'
import {
  useListing,
  useListingRatings,
  useMarket,
  usePopularListings,
  usePutListing,
  useRateListing,
  useRemoveRating,
  useSaveListing,
  useTagSuggestions,
  useUnlist,
} from './market-hooks'
import { useRecordUse } from './hooks'
import { createHttpDataLayer } from './http/layer'
import { keys } from './http/keys'
import { DataProvider } from './provider'
import type { DataLayer } from './repos'

let queryClient: QueryClient
let layer: DataLayer
let seen: Seen[]

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  server.use(...sessionHandlers())
  seen = record()
})
afterEach(() => {
  queryClient.clear()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <DataProvider layer={layer}>{children}</DataProvider>
  </QueryClientProvider>
)
const render = <T,>(hook: () => T) => renderHook(hook, { wrapper })
const count = (path: string) => seen.filter((s) => s.method === 'GET' && s.path.startsWith(path)).length

const listing = (postId: string, extra: Partial<ListingWire> = {}): ListingWire => ({
  postId,
  title: `Title ${postId}`,
  category: 'prompts',
  tags: [],
  listedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  saveCount: 0,
  usedCount: 0,
  ratingCount: 0,
  ratingSum: 0,
  listed: true,
  viewerSaved: false,
  ...extra,
})
const card = (postId: string): MarketCardWire => ({ postId, type: 'prompt', listing: listing(postId), author: OTHER })

describe('posts and the market lists', () => {
  it('reads the market list and the popular list again after a post is created, edited or deleted', async () => {
    server.use(
      http.get('*/api/data/market', () => data({ items: [card('p1')], nextCursor: null } as never)),
      http.get('*/api/data/market/popular', () => data([] as never)),
      http.post('*/api/data/posts', () => data(post('p2') as never)),
      http.patch('*/api/data/posts/p2', () => data(post('p2', { caption: 'edited' }) as never)),
      http.delete('*/api/data/posts/p2', () => empty()),
    )
    const { result } = render(() => ({ list: useMarket({}), popular: usePopularListings() }))
    await waitFor(() => expect(result.current.popular.status).toBe('ready'))
    await waitFor(() => expect(result.current.list.status).toBe('ready'))
    const reads = () => seen.filter((s) => s.method === 'GET' && (s.path === '/api/data/market' || s.path === '/api/data/market/popular')).length
    expect(reads()).toBe(2)
    await act(() => layer.posts.create('me', { type: 'text', caption: 'x' }))
    await waitFor(() => expect(reads()).toBe(4))
    await act(() => layer.posts.update('me', 'p2', { caption: 'edited' }))
    await waitFor(() => expect(reads()).toBe(6))
    await act(() => layer.posts.remove('me', 'p2'))
    await waitFor(() => expect(reads()).toBe(8))
  })
})

describe('useMarket', () => {
  it('reads pages with the offset cursor and keeps a card that two pages both hold once', async () => {
    server.use(
      http.get('*/api/data/market', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor')
        return cursor
          ? data({ items: [card('p2'), card('p3')], nextCursor: null } as never)
          : data({ items: [card('p1'), card('p2')], nextCursor: '2' } as never)
      }),
    )
    const { result } = render(() => useMarket({ q: 'react' }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.data?.map((c) => c.postId)).toEqual(['p1', 'p2'])
    expect(result.current.hasMore).toBe(true)
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.hasMore).toBe(false))
    expect(result.current.data?.map((c) => c.postId)).toEqual(['p1', 'p2', 'p3'])
    expect(seen.filter((s) => s.path.startsWith('/api/data/market')).map((s) => s.path)).toEqual([
      '/api/data/market?q=react',
      '/api/data/market?q=react&cursor=2',
    ])
  })

  it('has no more pages when the server sends no cursor, and loadMore then does nothing', async () => {
    server.use(http.get('*/api/data/market', () => data({ items: [card('p1')], nextCursor: null } as never)))
    const { result } = render(() => useMarket({}))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.hasMore).toBe(false)
    act(() => result.current.loadMore())
    expect(count('/api/data/market')).toBe(1)
  })

  it('gives each filter its own list and no sort unless one is chosen', async () => {
    server.use(http.get('*/api/data/market', () => data({ items: [], nextCursor: null } as never)))
    const { result, rerender } = renderHook((q: Parameters<typeof useMarket>[0]) => useMarket(q), { wrapper, initialProps: { tab: 'all' } as Parameters<typeof useMarket>[0] })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    rerender({ tab: 'saved', sort: 'used' })
    await waitFor(() => expect(count('/api/data/market')).toBe(2))
    expect(seen.filter((s) => s.path.startsWith('/api/data/market')).map((s) => s.path)).toEqual([
      '/api/data/market?tab=all',
      '/api/data/market?sort=used&tab=saved',
    ])
  })

  it('reports offline with no data', async () => {
    onlineManager.setOnline(false)
    const { result } = render(() => useMarket({}))
    await waitFor(() => expect(result.current.status).toBe('offline'))
    expect(result.current.data).toBeUndefined()
  })

  it('a failed next page keeps the cards and offers a retry', async () => {
    let fail = true
    server.use(
      http.get('*/api/data/market', ({ request }) => {
        if (!new URL(request.url).searchParams.has('cursor')) return data({ items: [card('p1')], nextCursor: '1' } as never)
        if (fail) return failure(500, 'server')
        return data({ items: [card('p2')], nextCursor: null } as never)
      }),
    )
    const { result } = render(() => useMarket({}))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.loadMoreError).toBe(true))
    expect(result.current.data).toHaveLength(1)
    fail = false
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.data).toHaveLength(2))
  })
})

describe('useListing, usePopularListings, useTagSuggestions', () => {
  it('useListing reads one listing, and a hidden one is an error state', async () => {
    server.use(
      http.get('*/api/data/listings/p1', () => data(listing('p1') as never)),
      http.get('*/api/data/listings/p2', () => failure(404, 'not_found')),
    )
    const one = render(() => useListing('p1'))
    await waitFor(() => expect(one.result.current.data?.postId).toBe('p1'))
    const gone = render(() => useListing('p2'))
    await waitFor(() => expect(gone.result.current.status).toBe('error'))
    expect(gone.result.current.error?.code).toBe('not_found')
  })

  it('usePopularListings reads up to three and waits when disabled', async () => {
    server.use(http.get('*/api/data/market/popular', () => data([card('p1'), card('p2')] as never)))
    const off = render(() => usePopularListings({ enabled: false }))
    await act(() => delay(20))
    expect(off.result.current.data).toBeUndefined()
    expect(count('/api/data/market/popular')).toBe(0)
    const on = render(() => usePopularListings())
    await waitFor(() => expect(on.result.current.data).toHaveLength(2))
  })

  it('useTagSuggestions asks for the prefix, and does not ask for a blank one', async () => {
    server.use(http.get('*/api/data/market/tags', () => data([{ tag: 'react', count: 4 }] as never)))
    const blank = render(() => useTagSuggestions(''))
    await act(() => delay(20))
    expect(count('/api/data/market/tags')).toBe(0)
    expect(blank.result.current.data).toBeUndefined()
    const some = render(() => useTagSuggestions('re'))
    await waitFor(() => expect(some.result.current.data).toEqual([{ tag: 'react', count: 4 }]))
    expect(seen.find((s) => s.path.startsWith('/api/data/market/tags'))?.path).toBe('/api/data/market/tags?prefix=re')
  })
})

describe('useListingRatings', () => {
  it('pages the reviews and keeps each person once', async () => {
    const rating = (id: string) => ({ postId: 'p1', user: { ...OTHER, id }, stars: 4, createdAt: '2026-01-02T00:00:00.000Z' })
    server.use(
      http.get('*/api/data/listings/p1/ratings', ({ request }) =>
        new URL(request.url).searchParams.has('cursor')
          ? data({ items: [rating('u2'), rating('u3')], nextCursor: null } as never)
          : data({ items: [rating('u1'), rating('u2')], nextCursor: 'c' } as never),
      ),
    )
    const { result } = render(() => useListingRatings('p1'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.hasMore).toBe(false))
    expect(result.current.data?.map((r) => r.user.id)).toEqual(['u1', 'u2', 'u3'])
  })
})

describe('the callbacks', () => {
  it('useSaveListing shows the save before the server answers', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    server.use(
      http.put('*/api/data/listings/p1/save', async () => {
        await delay(60)
        return data({ saved: true, saveCount: 1 })
      }),
    )
    const { result } = render(() => ({ save: useSaveListing(), listing: useListing('p1') }))
    await waitFor(() => expect(result.current.listing.data?.viewerSaved).toBe(false))
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.save('p1', true)
    })
    await waitFor(() => expect(result.current.listing.data).toMatchObject({ viewerSaved: true, saveCount: 1 }))
    await act(() => pending)
  })

  it('useSaveListing takes the save back and rejects when offline', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    const { result } = render(() => ({ save: useSaveListing(), listing: useListing('p1') }))
    await waitFor(() => expect(result.current.listing.data).toBeDefined())
    onlineManager.setOnline(false)
    await act(async () => {
      await expect(result.current.save('p1', true)).rejects.toMatchObject({ code: 'offline' })
    })
    expect(queryClient.getQueryData<ListingWire>(keys.listing('p1'))).toMatchObject({ viewerSaved: false, saveCount: 0 })
  })

  it('useRateListing rates and unrates', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    server.use(
      http.put('*/api/data/listings/p1/rating', () => data({ ratingCount: 1, ratingSum: 5 })),
      http.delete('*/api/data/listings/p1/rating', () => data({ ratingCount: 0, ratingSum: 0 })),
      http.get('*/api/data/listings/p1/ratings', () => data({ items: [], nextCursor: null } as never)),
    )
    const { result } = render(() => useRateListing())
    await act(() => result.current.rate('p1', { stars: 5 }))
    expect(queryClient.getQueryData<ListingWire>(keys.listing('p1'))).toMatchObject({ ratingCount: 1, ratingSum: 5, viewerRating: { stars: 5 } })
    await act(() => result.current.unrate('p1'))
    expect(queryClient.getQueryData<ListingWire>(keys.listing('p1'))).toMatchObject({ ratingCount: 0, ratingSum: 0 })
  })

  it('useRecordUse sends the use and hands back nothing', async () => {
    server.use(http.post('*/api/data/listings/p1/use', () => empty()))
    const { result } = render(() => useRecordUse())
    expect(result.current('p1', 'copy')).toBeUndefined()
    await waitFor(() => expect(seen.some((s) => s.method === 'POST' && s.path === '/api/data/listings/p1/use')).toBe(true))
  })

  it.each([
    ['a 429', () => HttpResponse.json({ error: { code: 'rate_limited', message: 'x' } }, { status: 429 })],
    ['a server error', () => failure(500, 'server')],
    ['a missing listing', () => failure(404, 'not_found')],
  ])('useRecordUse shows nothing for %s', async (_name, reply) => {
    server.use(http.post('*/api/data/listings/p1/use', reply))
    const { result } = render(() => useRecordUse())
    result.current('p1', 'github')
    await waitFor(() => expect(seen.some((s) => s.method === 'POST')).toBe(true))
    await act(() => delay(30))
    // Vitest fails the run on an unhandled rejection: reaching here with no error is the check.
  })

  it('useRecordUse sends nothing when offline, and says nothing', async () => {
    onlineManager.setOnline(false)
    const { result } = render(() => useRecordUse())
    result.current('p1', 'copy')
    await act(() => delay(20))
    expect(seen.some((s) => s.method === 'POST')).toBe(false)
  })

  it('usePutListing, useUnlist and useRemoveRating call the repo', async () => {
    server.use(
      http.put('*/api/data/posts/p1/listing', () => data(listing('p1', { title: 'Debounce' }) as never)),
      http.delete('*/api/data/posts/p1/listing', () => empty()),
      http.delete('*/api/data/listings/p1/ratings/u2', () => empty()),
    )
    const { result } = render(() => ({ put: usePutListing(), unlist: useUnlist(), remove: useRemoveRating() }))
    expect(await act(() => result.current.put('p1', { title: 'Debounce', category: 'prompts', tags: [] }))).toMatchObject({ title: 'Debounce' })
    await act(() => result.current.unlist('p1'))
    await act(() => result.current.remove('p1', 'u2'))
    expect(seen.filter((s) => s.method !== 'GET').map((s) => `${s.method} ${s.path}`)).toEqual([
      'PUT /api/data/posts/p1/listing',
      'DELETE /api/data/posts/p1/listing',
      'DELETE /api/data/listings/p1/ratings/u2',
    ])
  })
})
