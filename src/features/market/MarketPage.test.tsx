// The market page (MK.13): the address is the state; every state the spec names (loading, empty, no results, offline, error,
// results, paging, the three tabs, the sort labels), in English and Hebrew.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListingWire, MarketCardWire } from '@shared/market-api.ts'
import { createHttpDataLayer, DataProvider } from '@/data'
import { ME, OTHER, PATHS, data, failure, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import { ensureMarketStrings } from '@/i18n/market'
import mkHe from '@/i18n/market.he.json'
import { ThemeProvider } from '@/design/theme'
import { Toaster } from '@/components/ui/sonner'
import { MarketPage } from './MarketPage'

const wire = (postId: string, extra: Partial<ListingWire> = {}): ListingWire => ({
  postId,
  title: `Listing ${postId}`,
  category: 'prompts',
  tags: ['react'],
  listedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  saveCount: 3,
  usedCount: 5,
  ratingCount: 2,
  ratingSum: 9,
  listed: true,
  viewerSaved: false,
  ...extra,
})
const card = (postId: string, extra: Partial<MarketCardWire> = {}, listing: Partial<ListingWire> = {}): MarketCardWire => ({
  postId,
  type: 'prompt',
  listing: wire(postId, listing),
  author: OTHER,
  preview: 'You are a reviewer.\n  Keep indentation.',
  ...extra,
})

let pages: (request: URL) => { items: MarketCardWire[]; nextCursor: string | null }
let seen: Seen[]

const marketRequests = () => seen.filter((r) => r.method === 'GET' && r.path.startsWith(PATHS.market + '?')).map((r) => new URL(r.path, 'http://x').searchParams)

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await ensureMarketStrings()
})
afterAll(() => server.close())
beforeEach(() => {
  pages = () => ({ items: [card('p1')], nextCursor: null })
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.market}`, ({ request }) => data(pages(new URL(request.url)) as never)),
    http.put(`*${PATHS.listingSave}`, () => data({ saved: true, saveCount: 4 })),
    http.delete(`*${PATHS.listingSave}`, () => data({ saved: false, saveCount: 3 })),
  )
  seen = record()
})
afterEach(async () => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  vi.unstubAllGlobals()
  await initI18n('en')
  await ensureMarketStrings()
})

function open(url = '/market') {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      { path: '/market', element: <MarketPage /> },
      { path: '/p/:postId', element: <p>post page</p> },
      { path: '/compose', element: <p>composer</p> },
    ],
    { initialEntries: [url] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <Toaster />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return router
}
const here = (router: ReturnType<typeof open>) => router.state.location.pathname + router.state.location.search
const sentinelsInView = () =>
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      callback: IntersectionObserverCallback
      constructor(callback: IntersectionObserverCallback) {
        this.callback = callback
      }
      observe() {
        this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as never)
      }
      disconnect() {}
    },
  )

describe('the market page: states', () => {
  it('shows the title, the document title and a loading status first', async () => {
    server.use(http.get(`*${PATHS.market}`, async () => (await delay(150), HttpResponse.json({ data: { items: [], nextCursor: null } }))))
    open()
    expect(screen.getByRole('heading', { level: 1, name: 'Market' })).toBeInTheDocument()
    expect(document.title).toBe('Market | PromptPit')
    expect(await screen.findByRole('status', { name: 'Loading the market' })).toBeInTheDocument()
    expect(await screen.findByText('Nothing is listed yet')).toBeInTheDocument()
  })

  it('has Pit, a message and one violet link to the composer when nothing is listed', async () => {
    pages = () => ({ items: [], nextCursor: null })
    open()
    expect(await screen.findByText('Nothing is listed yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Create a post' })).toHaveAttribute('href', '/compose')
  })

  it('says nothing matches with Clear filters, which empties the search and the filters', async () => {
    pages = () => ({ items: [], nextCursor: null })
    const router = open('/market?q=zzz&category=scripts_tools&tag=react&sort=saved')
    expect(await screen.findByText('Nothing matches')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(here(router)).toBe('/market'))
    expect(await screen.findByText('Nothing is listed yet')).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search the market' })).toHaveValue('')
  })

  it('says it needs a connection when offline, with Retry', async () => {
    onlineManager.setOnline(false)
    open()
    expect(await screen.findByText(/offline|connection/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument()
  })

  it('says the list did not load, with Retry that asks again', async () => {
    server.use(http.get(`*${PATHS.market}`, () => failure(403, 'forbidden')))
    open()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    server.use(http.get(`*${PATHS.market}`, () => data({ items: [card('p1')], nextCursor: null } as never)))
    await userEvent.click(screen.getByRole('button', { name: /retry/i }))
    expect(await screen.findByRole('link', { name: 'Listing p1' })).toBeInTheDocument()
  })
})

describe('the market page: cards', () => {
  it('shows title, category, tags, author, preview, "New" with the count, saves and used; the title opens the post', async () => {
    const router = open()
    const link = await screen.findByRole('link', { name: 'Listing p1' })
    const item = link.closest('article')!
    expect(within(item).getByText('Prompts')).toBeInTheDocument()
    expect(within(item).getByRole('link', { name: 'Tag: react' })).toHaveAttribute('href', '/market?tag=react')
    expect(within(item).getByRole('link', { name: 'Omar' })).toHaveAttribute('href', '/u/omar')
    expect(within(item).getByRole('img', { name: 'Prompt' })).toBeInTheDocument()
    expect(within(item).getByText('New')).toBeInTheDocument()
    expect(within(item).getByText('2 ratings')).toBeInTheDocument()
    expect(within(item).getByText('3 saves')).toBeInTheDocument()
    expect(within(item).getByText('5 people used it')).toBeInTheDocument()
    await userEvent.click(link)
    await waitFor(() => expect(here(router)).toBe('/p/p1'))
  })

  it('shows the preview left to right without wrapping, the repo line for a project, and the average from 3 ratings', async () => {
    pages = () => ({
      items: [
        card('p1', { type: 'code', preview: '\tconst x = 1  \nreturn x' }, { ratingCount: 12, ratingSum: 55 }),
        card('p2', { type: 'link', preview: undefined, repo: { owner: 'acme', name: 'starter', url: 'https://github.com/acme/starter' } as never }),
      ],
      nextCursor: null,
    })
    open()
    await screen.findByRole('link', { name: 'Listing p1' })
    const preview = screen.getByText(/const x = 1/)
    expect(preview.tagName).toBe('PRE')
    expect(preview).toHaveAttribute('dir', 'ltr')
    expect(preview.textContent).toBe('\tconst x = 1  \nreturn x')
    expect(screen.getByText('4.6')).toBeInTheDocument()
    const repo = screen.getByText('acme/starter')
    expect(repo.closest('p')).toHaveAttribute('dir', 'ltr')
  })

  it('sets the Hebrew title right to left and the preview left to right in the Hebrew UI', async () => {
    await initI18n('he')
    await ensureMarketStrings()
    pages = () => ({ items: [card('p1', { preview: '// הערה\nconst a = 1' }, { title: 'עוזר לסקירת קוד', category: 'claude_md' })], nextCursor: null })
    open()
    const title = await screen.findByRole('link', { name: 'עוזר לסקירת קוד' })
    expect(title).toHaveAttribute('dir', 'rtl')
    expect(screen.getByText(/const a = 1/)).toHaveAttribute('dir', 'ltr')
    expect(screen.getByRole('heading', { level: 1, name: 'שוק' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: mkHe.market.category.claude_md })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: mkHe.market.page.tab.mine })).toBeInTheDocument()
  })

  it('saves at once with aria-pressed and unsaves again; the author of a listing cannot save it', async () => {
    pages = () => ({ items: [card('p1'), card('p2', { author: ME })], nextCursor: null })
    open()
    const button = await screen.findByRole('button', { name: /^Save .*Listing p1/ })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: /^Save .*Listing p2/ })).toBeNull()
    await userEvent.click(button)
    await waitFor(() => expect(screen.getByRole('button', { name: /^Save .*Listing p1/ })).toHaveAttribute('aria-pressed', 'true'))
    expect(seen.some((r) => r.method === 'PUT' && r.path.endsWith('/listings/p1/save'))).toBe(true)
  })

  it('has no violet button next to the cards', async () => {
    open()
    await screen.findByRole('link', { name: 'Listing p1' })
    expect(document.body.querySelectorAll('.bg-brand').length).toBe(0)
  })
})

describe('the market page: the address is the state', () => {
  it('sends one request, with the search, 300 ms after the last key', async () => {
    const router = open()
    await screen.findByRole('link', { name: 'Listing p1' })
    const before = marketRequests().length
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search the market' }), 'rea')
    expect(marketRequests().length).toBe(before)
    await waitFor(() => expect(here(router)).toBe('/market?q=rea'))
    await waitFor(() => expect(marketRequests().at(-1)?.get('q')).toBe('rea'))
    expect(marketRequests().filter((p) => p.has('q')).map((p) => p.get('q'))).toEqual(['rea'])
    expect(marketRequests().length).toBe(before + 1)
  })

  it('treats a blank search as no search and keeps the field in step with the address', async () => {
    const router = open('/market?q=hello')
    const field = await screen.findByRole('searchbox', { name: 'Search the market' })
    expect(field).toHaveValue('hello')
    await userEvent.clear(field)
    await userEvent.type(field, '   ')
    await waitFor(() => expect(here(router)).toBe('/market'))
    await waitFor(() => expect(marketRequests().at(-1)?.has('q')).toBe(false))
  })

  it('chooses and clears a category; All is the way back', async () => {
    const router = open()
    await screen.findByRole('link', { name: 'Listing p1' })
    const all = screen.getByRole('button', { name: 'All' })
    expect(all).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Prompts' }))
    await waitFor(() => expect(here(router)).toBe('/market?category=prompts'))
    expect(screen.getByRole('button', { name: 'Prompts' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(marketRequests().at(-1)?.get('category')).toBe('prompts'))
    await userEvent.click(screen.getByRole('button', { name: 'Prompts' }))
    await waitFor(() => expect(here(router)).toBe('/market'))
  })

  it('opens ?tag= from a tag on a card, shows it as a filter and removes it again', async () => {
    const router = open()
    await userEvent.click(await screen.findByRole('link', { name: 'Tag: react' }))
    await waitFor(() => expect(here(router)).toBe('/market?tag=react'))
    await waitFor(() => expect(marketRequests().at(-1)?.get('tag')).toBe('react'))
    await userEvent.click(await screen.findByRole('button', { name: /Remove the tag filter/ }))
    await waitFor(() => expect(here(router)).toBe('/market'))
  })

  it('names the sort Newest without a search, and sends no sort until one is picked', async () => {
    const router = open()
    await screen.findByRole('link', { name: 'Listing p1' })
    expect(marketRequests()[0]!.has('sort')).toBe(false)
    expect(screen.getByRole('button', { name: 'Sort: Newest' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sort: Newest' }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Most saved' }))
    await waitFor(() => expect(here(router)).toBe('/market?sort=saved'))
    await waitFor(() => expect(marketRequests().at(-1)?.get('sort')).toBe('saved'))
  })

  it('names the sort Relevance with a search until one is picked, and Relevance takes the pick away', async () => {
    const router = open('/market?q=react')
    await screen.findByRole('link', { name: 'Listing p1' })
    expect(marketRequests()[0]!.has('sort')).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'Sort: Relevance' }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Newest' }))
    await waitFor(() => expect(here(router)).toBe('/market?q=react&sort=newest'))
    await waitFor(() => expect(marketRequests().at(-1)?.get('sort')).toBe('newest'))
    expect(screen.getByRole('button', { name: 'Sort: Newest' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sort: Newest' }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Relevance' }))
    await waitFor(() => expect(here(router)).toBe('/market?q=react'))
  })

  it('ignores a bad address value: unknown category, sort and tab fall back to the defaults', async () => {
    open('/market?category=food&sort=best&tab=everyone&q=%20')
    await screen.findByRole('link', { name: 'Listing p1' })
    expect(marketRequests()).toHaveLength(1)
    expect([...marketRequests()[0]!.entries()]).toEqual([['tab', 'all']])
  })
})

describe('the market page: tabs', () => {
  it('moves between All, Saved and My listings by the address, keeping the filters', async () => {
    const router = open('/market?category=prompts')
    await screen.findByRole('link', { name: 'Listing p1' })
    expect(screen.getByRole('tab', { name: 'All', selected: true })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Saved' }))
    await waitFor(() => expect(here(router)).toBe('/market?category=prompts&tab=saved'))
    await waitFor(() => expect(marketRequests().at(-1)?.get('tab')).toBe('saved'))
    await userEvent.click(screen.getByRole('tab', { name: 'My listings' }))
    await waitFor(() => expect(here(router)).toBe('/market?category=prompts&tab=mine'))
    await userEvent.click(screen.getByRole('tab', { name: 'All' }))
    await waitFor(() => expect(here(router)).toBe('/market?category=prompts'))
  })

  it('says nothing is saved on an empty Saved tab, with no action', async () => {
    pages = () => ({ items: [], nextCursor: null })
    open('/market?tab=saved')
    expect(await screen.findByText('Nothing saved yet')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Create a post' })).toBeNull()
  })

  it('says you have no listings on an empty My listings tab, with the link to the composer', async () => {
    pages = () => ({ items: [], nextCursor: null })
    open('/market?tab=mine')
    expect(await screen.findByText('You have no listings yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Create a post' })).toHaveAttribute('href', '/compose')
  })

  it('shows an unlisted post of mine with "Not in the market" and no Save', async () => {
    pages = () => ({ items: [card('p1', { author: ME }, { listed: false })], nextCursor: null })
    open('/market?tab=mine')
    const link = await screen.findByRole('link', { name: 'Listing p1' })
    expect(within(link.closest('article')!).getByText('Not in the market')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull()
  })
})

describe('the market page: paging', () => {
  it('asks for the next page with the cursor when the end comes near, and shows a repeated listing once', async () => {
    sentinelsInView()
    const first = Array.from({ length: 10 }, (_, n) => card(`a${n}`))
    pages = (url) =>
      url.searchParams.get('cursor') === 'c1'
        ? { items: [card('a9'), card('b0'), card('b1')], nextCursor: null }
        : { items: first, nextCursor: 'c1' }
    open()
    await screen.findByRole('link', { name: 'Listing b1' })
    expect(screen.getAllByRole('article')).toHaveLength(12)
    expect(screen.getAllByRole('link', { name: 'Listing a9' })).toHaveLength(1)
    expect(marketRequests().map((p) => p.get('cursor'))).toEqual([null, 'c1'])
    expect(screen.queryByTestId('load-more')).toBeNull()
  })
})
