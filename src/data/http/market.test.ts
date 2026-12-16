// The market repository over msw (PLAN MK.8, MK-spec "Client"): the requests, the optimistic save and rating, the rollbacks.
import { QueryClient, type InfiniteData } from '@tanstack/react-query'
import { onlineManager } from '@tanstack/react-query'
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListingWire, MarketCardWire, MarketPageWire } from '@shared/market-api.ts'
import type { DataLayer } from '../repos'
import type { Post } from '../types'
import { keys } from './keys'
import { createHttpDataLayer } from './layer'
import { OTHER, data, empty, failure, post, record, server, sessionHandlers, type Seen } from './test-server'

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
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  localStorage.clear()
})

const sent = () => seen.filter((s) => s.path !== '/api/auth/get-session' && s.path !== '/api/data/me')

const listing = (postId: string, extra: Partial<ListingWire> = {}): ListingWire => ({
  postId,
  title: `Title ${postId}`,
  category: 'prompts',
  tags: ['react'],
  listedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  saveCount: 2,
  usedCount: 0,
  ratingCount: 2,
  ratingSum: 8,
  listed: true,
  viewerSaved: false,
  ...extra,
})
const card = (postId: string, extra: Partial<ListingWire> = {}): MarketCardWire => ({
  postId,
  type: 'prompt',
  listing: listing(postId, extra),
  author: OTHER,
  preview: 'a\nb\nc',
})

const cachedListing = (id: string) => queryClient.getQueryData<ListingWire>(keys.listing(id))
const cachedCard = (id: string) =>
  queryClient.getQueryData<InfiniteData<MarketPageWire>>(keys.marketList({ q: 'x' }))?.pages.flatMap((p) => p.items).find((c) => c.postId === id)

describe('reads', () => {
  it('search sends the filters, the offset cursor and nothing that is unset', async () => {
    server.use(http.get('*/api/data/market', () => data({ items: [card('p1')], nextCursor: '10' } as never)))
    const page = await layer.market.search({ q: 'react', tag: 'react', sort: 'saved', tab: 'saved' }, '10')
    expect(page).toMatchObject({ items: [{ postId: 'p1' }], nextCursor: '10' })
    expect(sent().map((s) => s.path)).toEqual(['/api/data/market?q=react&tag=react&sort=saved&tab=saved&cursor=10'])
  })

  it('search with no filters sends no query string', async () => {
    server.use(http.get('*/api/data/market', () => data({ items: [], nextCursor: null } as never)))
    await layer.market.search({})
    expect(sent().map((s) => s.path)).toEqual(['/api/data/market'])
  })

  it('refuses a card whose category is not one of the eight', async () => {
    server.use(http.get('*/api/data/market', () => data({ items: [card('p1', { category: 'gadgets' as never })], nextCursor: null } as never)))
    await expect(layer.market.search({})).rejects.toMatchObject({ code: 'server' })
  })

  it('listing, ratings, tags and popular read their routes', async () => {
    server.use(
      http.get('*/api/data/listings/p1', () => data(listing('p1') as never)),
      http.get('*/api/data/listings/p1/ratings', () =>
        data({ items: [{ postId: 'p1', user: OTHER, stars: 4, review: 'Good', createdAt: '2026-01-02T00:00:00.000Z' }], nextCursor: 'c2' } as never),
      ),
      http.get('*/api/data/market/tags', () => data([{ tag: 'react', count: 3 }] as never)),
      http.get('*/api/data/market/popular', () => data([card('p1')] as never)),
    )
    expect(await layer.market.listing('p1')).toMatchObject({ postId: 'p1', viewerSaved: false })
    expect(await layer.market.ratings('p1', 'c1')).toMatchObject({ items: [{ stars: 4 }], nextCursor: 'c2' })
    expect(await layer.market.tags('re')).toEqual([{ tag: 'react', count: 3 }])
    expect(await layer.market.popular()).toHaveLength(1)
    expect(sent().map((s) => s.path)).toEqual([
      '/api/data/listings/p1',
      '/api/data/listings/p1/ratings?cursor=c1',
      '/api/data/market/tags?prefix=re',
      '/api/data/market/popular',
    ])
  })
})

describe('listing writes', () => {
  const input = { title: 'Debounce', category: 'code_snippets' as const, tags: ['react'] }

  it('putListing sends the input, stores the answer and shows the post as listed', async () => {
    queryClient.setQueryData(keys.post('p1'), post('p1', { type: 'prompt', prompt: 'x' } as Partial<Post>))
    server.use(http.put('*/api/data/posts/p1/listing', () => data(listing('p1', { title: 'Debounce', category: 'code_snippets' }) as never)))
    const result = await layer.market.putListing('p1', input)
    expect(result.title).toBe('Debounce')
    expect(sent()[0]).toMatchObject({ method: 'PUT', path: '/api/data/posts/p1/listing' })
    await vi.waitFor(() => expect(sent()[0]!.body).toEqual(input))
    expect(cachedListing('p1')).toMatchObject({ title: 'Debounce', listed: true })
    expect(queryClient.getQueryData<Post>(keys.post('p1'))?.listing).toEqual({ title: 'Debounce', category: 'code_snippets', tags: ['react'], listed: true })
  })

  it('unlist sends DELETE and shows the post and the listing as not listed', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    queryClient.setQueryData(keys.post('p1'), post('p1', { type: 'prompt', prompt: 'x', listing: { title: 'T', category: 'prompts', tags: [], listed: true } } as Partial<Post>))
    server.use(http.delete('*/api/data/posts/p1/listing', empty))
    await layer.market.unlist('p1')
    expect(sent()[0]).toMatchObject({ method: 'DELETE', path: '/api/data/posts/p1/listing' })
    expect(cachedListing('p1')?.listed).toBe(false)
    expect(queryClient.getQueryData<Post>(keys.post('p1'))?.listing?.listed).toBe(false)
  })

  it('removeRating sends the admin DELETE', async () => {
    server.use(http.delete('*/api/data/listings/p1/ratings/u2', empty))
    await layer.market.removeRating('p1', 'u2')
    expect(sent()[0]).toMatchObject({ method: 'DELETE', path: '/api/data/listings/p1/ratings/u2' })
  })
})

describe('save', () => {
  it('flips the listing and every card before the server answers, then takes the server count', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    queryClient.setQueryData<InfiniteData<MarketPageWire>>(keys.marketList({ q: 'x' }), {
      pages: [{ items: [card('p1')], nextCursor: null }],
      pageParams: [undefined],
    })
    server.use(
      http.put('*/api/data/listings/p1/save', async () => {
        await delay(50)
        return data({ saved: true, saveCount: 7 })
      }),
    )
    const pending = layer.market.setSaved('p1', true)
    await vi.waitFor(() => expect(cachedListing('p1')).toMatchObject({ viewerSaved: true, saveCount: 3 }))
    expect(cachedCard('p1')?.listing).toMatchObject({ viewerSaved: true, saveCount: 3 })
    expect(await pending).toEqual({ saved: true, saveCount: 7 })
    expect(cachedListing('p1')).toMatchObject({ viewerSaved: true, saveCount: 7 })
    expect(cachedCard('p1')?.listing.saveCount).toBe(7)
  })

  it('unsaving sends DELETE and takes one off', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1', { viewerSaved: true }))
    server.use(http.delete('*/api/data/listings/p1/save', () => data({ saved: false, saveCount: 1 })))
    await layer.market.setSaved('p1', false)
    expect(cachedListing('p1')).toMatchObject({ viewerSaved: false, saveCount: 1 })
    expect(sent()[0]).toMatchObject({ method: 'DELETE' })
  })

  it('rolls back when offline', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    onlineManager.setOnline(false)
    await expect(layer.market.setSaved('p1', true)).rejects.toMatchObject({ code: 'offline' })
    expect(cachedListing('p1')).toMatchObject({ viewerSaved: false, saveCount: 2 })
  })

  it.each([
    ['forbidden', 403, 'own_listing'],
    ['not_found', 404, undefined],
  ])('rolls back on a %s answer', async (code, status, reason) => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    server.use(http.put('*/api/data/listings/p1/save', () => failure(status, code, reason)))
    await expect(layer.market.setSaved('p1', true)).rejects.toMatchObject({ code })
    expect(cachedListing('p1')).toMatchObject({ viewerSaved: false, saveCount: 2 })
  })

  it('does not count a save that the listing already shows', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1', { viewerSaved: true }))
    server.use(http.put('*/api/data/listings/p1/save', async () => {
      await delay(20)
      return data({ saved: true, saveCount: 2 })
    }))
    const pending = layer.market.setSaved('p1', true)
    await vi.waitFor(() => expect(cachedListing('p1')?.saveCount).toBe(2))
    await pending
  })

  it('sends quick taps in order, and the last one decides what is shown', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    const order: string[] = []
    server.use(
      http.put('*/api/data/listings/p1/save', async () => {
        order.push('PUT')
        await delay(30)
        return data({ saved: true, saveCount: 3 })
      }),
      http.delete('*/api/data/listings/p1/save', () => {
        order.push('DELETE')
        return data({ saved: false, saveCount: 2 })
      }),
    )
    const first = layer.market.setSaved('p1', true)
    const second = layer.market.setSaved('p1', false)
    await Promise.all([first, second])
    expect(order).toEqual(['PUT', 'DELETE'])
    expect(cachedListing('p1')).toMatchObject({ viewerSaved: false, saveCount: 2 })
  })

  it('a failed earlier tap does not undo a later one', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    server.use(
      http.put('*/api/data/listings/p1/save', () => failure(500, 'server')),
      http.delete('*/api/data/listings/p1/save', () => data({ saved: false, saveCount: 2 })),
    )
    const first = layer.market.setSaved('p1', true).catch(() => 'failed')
    const second = layer.market.setSaved('p1', false)
    await Promise.all([first, second])
    expect(cachedListing('p1')).toMatchObject({ viewerSaved: false, saveCount: 2 })
  })
})

describe('rate', () => {
  it('shows the new rating and totals at once, then takes the server totals', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    server.use(
      http.put('*/api/data/listings/p1/rating', async () => {
        await delay(40)
        return data({ ratingCount: 3, ratingSum: 13 })
      }),
    )
    const pending = layer.market.rate('p1', { stars: 5, review: 'Great' })
    await vi.waitFor(() =>
      expect(cachedListing('p1')).toMatchObject({ viewerRating: { stars: 5, review: 'Great' }, ratingCount: 3, ratingSum: 13 }),
    )
    expect(await pending).toEqual({ ratingCount: 3, ratingSum: 13 })
    await vi.waitFor(() => expect(sent()[0]!.body).toEqual({ stars: 5, review: 'Great' }))
  })

  it('changing the stars keeps the count and moves the sum', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1', { viewerRating: { stars: 4, review: 'Fine' } }))
    server.use(http.put('*/api/data/listings/p1/rating', async () => {
      await delay(20)
      return data({ ratingCount: 2, ratingSum: 9 })
    }))
    const pending = layer.market.rate('p1', { stars: 5, review: 'Fine' })
    await vi.waitFor(() => expect(cachedListing('p1')).toMatchObject({ ratingCount: 2, ratingSum: 9, viewerRating: { stars: 5 } }))
    await pending
  })

  it('rolls back to the old rating on an error', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1', { viewerRating: { stars: 4 } }))
    server.use(http.put('*/api/data/listings/p1/rating', () => failure(429, 'rate_limited')))
    await expect(layer.market.rate('p1', { stars: 1 })).rejects.toMatchObject({ code: 'rate_limited' })
    expect(cachedListing('p1')).toMatchObject({ ratingCount: 2, ratingSum: 8, viewerRating: { stars: 4 } })
  })

  it('unrate removes the rating, takes it from the totals and rolls back when refused', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1', { viewerRating: { stars: 4 } }))
    server.use(http.delete('*/api/data/listings/p1/rating', () => data({ ratingCount: 1, ratingSum: 4 })))
    await layer.market.unrate('p1')
    expect(cachedListing('p1')).toMatchObject({ ratingCount: 1, ratingSum: 4 })
    expect(cachedListing('p1')?.viewerRating).toBeUndefined()

    queryClient.setQueryData(keys.listing('p2'), listing('p2', { viewerRating: { stars: 4 } }))
    server.use(http.delete('*/api/data/listings/p2/rating', () => failure(500, 'server')))
    await expect(layer.market.unrate('p2')).rejects.toMatchObject({ code: 'server' })
    expect(cachedListing('p2')).toMatchObject({ ratingCount: 2, ratingSum: 8, viewerRating: { stars: 4 } })
  })
})

describe('use', () => {
  it('posts the way and answers nothing', async () => {
    server.use(http.post('*/api/data/listings/p1/use', () => empty()))
    await expect(layer.market.recordUse('p1', 'copy')).resolves.toBeUndefined()
    expect(sent()[0]).toMatchObject({ method: 'POST', path: '/api/data/listings/p1/use' })
    await vi.waitFor(() => expect(sent()[0]!.body).toEqual({ via: 'copy' }))
  })

  it('rejects with rate_limited on 429 (the hook, not the repo, hides it)', async () => {
    server.use(http.post('*/api/data/listings/p1/use', () => HttpResponse.json({ error: { code: 'rate_limited', message: 'x' } }, { status: 429 })))
    await expect(layer.market.recordUse('p1', 'github')).rejects.toMatchObject({ code: 'rate_limited' })
  })
})

describe('after the session ended', () => {
  it('a save refused with 401 leaves the emptied cache empty (nothing to roll back into)', async () => {
    queryClient.setQueryData(keys.listing('p1'), listing('p1'))
    server.use(http.put('*/api/data/listings/p1/save', () => failure(401, 'unauthenticated')))
    await expect(layer.market.setSaved('p1', true)).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(cachedListing('p1')).toBeUndefined()
  })
})
