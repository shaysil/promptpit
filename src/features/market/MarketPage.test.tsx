// The market page (MK.13): the address is the state; every state the spec names (loading, empty, no results, offline, error,
// results, paging, the three tabs, the sort labels), in English and Hebrew.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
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

const realMatchMedia = window.matchMedia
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
  window.matchMedia = realMatchMedia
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
/** The wide shell (640 px and up) for the test; phones are the default of jsdom. */
const wide = () => {
  window.matchMedia = ((query: string) => ({
    matches: 640 >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}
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

  it('has Pit, a message and one violet button to the composer when nothing is listed', async () => {
    pages = () => ({ items: [], nextCursor: null })
    const router = open()
    expect(await screen.findByText('Nothing is listed yet')).toBeInTheDocument()
    // One violet button, as on the feed: the composer's own screen on a phone.
    await userEvent.click(screen.getByRole('button', { name: 'Create a post' }))
    await waitFor(() => expect(here(router)).toBe('/compose'))
  })

  it('opens the composer dialog from the empty state from 640 px', async () => {
    wide()
    pages = () => ({ items: [], nextCursor: null })
    const router = open()
    const button = await screen.findByRole('button', { name: 'Create a post' })
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    await userEvent.click(button)
    await waitFor(() => expect(here(router)).toBe('/market?view=compose'))
  })

  it('says nothing matches with Clear filters, which empties the search and the filters', async () => {
    pages = () => ({ items: [], nextCursor: null })
    const router = open('/market?q=zzz&category=scripts_tools&tag=react&sort=saved')
    expect(await screen.findByText('Nothing matches')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(here(router)).toBe('/market'))
    expect(await screen.findByText('Nothing is listed yet')).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search the market' })).toHaveValue('')
    expect(screen.getByRole('searchbox', { name: 'Search the market' })).toHaveFocus()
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
    expect(within(item).getByText('Prompt')).toHaveClass('sr-only')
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

  it('the keyboard path: search, then the category chips, then the sort menu, then the cards and Save, in that order', async () => {
    pages = () => ({ items: [card('p1'), card('p2')], nextCursor: null })
    open()
    await screen.findByRole('link', { name: 'Listing p1' })
    const user = userEvent.setup()
    const order = async (...targets: HTMLElement[]) => {
      for (const target of targets) {
        await user.tab()
        expect(target).toHaveFocus()
      }
    }
    screen.getByRole('searchbox', { name: 'Search the market' }).focus()
    // The chips are in one row: All first, then the categories, then the tabs, then the sort button.
    await order(screen.getByRole('button', { name: 'All' }), screen.getByRole('button', { name: 'Prompts' }))
    screen.getByRole('button', { name: 'Scripts and tools' }).focus()
    await user.tab()
    expect(screen.getByRole('tab', { name: 'All', selected: true })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: /^Sort: / })).toHaveFocus()
    // The tab panel is a stop of the tabs pattern, then the first card: its Save button (toggled with Space, focus stays), then its title link.
    await user.tab()
    expect(screen.getByRole('tabpanel')).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: /^Save .*Listing p1/ })).toHaveFocus()
    await user.keyboard(' ')
    await waitFor(() => expect(screen.getByRole('button', { name: /^Save .*Listing p1/ })).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.getByRole('button', { name: /^Save .*Listing p1/ })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('link', { name: 'Listing p1' })).toHaveFocus()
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
    await userEvent.click(await screen.findByRole('button', { name: /Tag: .*react.*, remove the filter/ }))
    await waitFor(() => expect(here(router)).toBe('/market'))
    expect(screen.getByRole('searchbox', { name: 'Search the market' })).toHaveFocus()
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

describe('the market page: search, history and announcements', () => {
  it('is a search landmark, and Enter sends the search at once', async () => {
    const router = open()
    await screen.findByRole('link', { name: 'Listing p1' })
    expect(screen.getByRole('search')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search the market' }), 'react{Enter}')
    // No wait for the 300 ms: the address changed with the key.
    expect(here(router)).toBe('/market?q=react')
  })

  it('adds no history entry when a choice changes nothing', async () => {
    const router = open()
    await screen.findByRole('link', { name: 'Listing p1' })
    const key = router.state.location.key
    await userEvent.click(screen.getByRole('button', { name: 'All' }))
    await userEvent.click(screen.getByRole('tab', { name: 'All' }))
    expect(router.state.location.key).toBe(key)
  })

  it('follows Back and Forward: the field, the chips and the list read the address', async () => {
    const router = open()
    await screen.findByRole('link', { name: 'Listing p1' })
    await userEvent.click(screen.getByRole('button', { name: 'Prompts' }))
    await waitFor(() => expect(here(router)).toBe('/market?category=prompts'))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search the market' }), 'react{Enter}')
    expect(here(router)).toBe('/market?q=react&category=prompts')
    await userEvent.click(screen.getByRole('tab', { name: 'Saved' }))
    await waitFor(() => expect(here(router)).toBe('/market?q=react&category=prompts&tab=saved'))
    // The search replaced the category's entry, so Back goes tab, then the plain market.
    await act(() => router.navigate(-1))
    await waitFor(() => expect(here(router)).toBe('/market?q=react&category=prompts'))
    expect(screen.getByRole('tab', { name: 'All', selected: true })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search the market' })).toHaveValue('react')
    await act(() => router.navigate(-1))
    await waitFor(() => expect(here(router)).toBe('/market'))
    await waitFor(() => expect(screen.getByRole('searchbox', { name: 'Search the market' })).toHaveValue(''))
    expect(screen.getByRole('button', { name: 'Prompts' })).toHaveAttribute('aria-pressed', 'false')
    await act(() => router.navigate(1))
    await waitFor(() => expect(screen.getByRole('searchbox', { name: 'Search the market' })).toHaveValue('react'))
    expect(screen.getByRole('button', { name: 'Prompts' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(marketRequests().at(-1)?.get('q')).toBe('react'))
  })

  it('announces each new list once, politely, and not again for another page', async () => {
    sentinelsInView()
    pages = (url) =>
      url.searchParams.get('cursor') === 'c1' ? { items: [card('b0')], nextCursor: null } : { items: [card('a0'), card('a1')], nextCursor: 'c1' }
    open()
    const status = await screen.findByText('2 listings shown')
    expect(status).toHaveAttribute('aria-live', 'polite')
    await screen.findByRole('link', { name: 'Listing b0' })
    expect(screen.getByText('2 listings shown')).toBeInTheDocument()
    expect(screen.queryByText('3 listings shown')).toBeNull()
  })

  it('says it in Hebrew with the plural forms', async () => {
    await initI18n('he')
    await ensureMarketStrings()
    pages = () => ({ items: [card('a0'), card('a1')], nextCursor: null })
    open()
    expect(await screen.findByText(mkHe.market.page.resultsShown_two)).toBeInTheDocument()
  })
})

describe('the market page: failures', () => {
  it('shows Retry when the next page fails and asks for it again', async () => {
    sentinelsInView()
    let failNext = true
    pages = () => ({ items: [card('a0')], nextCursor: 'c1' })
    server.use(
      http.get(`*${PATHS.market}`, ({ request }) => {
        if (new URL(request.url).searchParams.get('cursor') === 'c1') {
          if (failNext) return failure(403, 'forbidden')
          return data({ items: [card('b0')], nextCursor: null } as never)
        }
        return data({ items: [card('a0')], nextCursor: 'c1' } as never)
      }),
    )
    open()
    await screen.findByRole('link', { name: 'Listing a0' })
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Listing a0' })).toBeInTheDocument()
    failNext = false
    await userEvent.click(screen.getByRole('button', { name: /retry/i }))
    expect(await screen.findByRole('link', { name: 'Listing b0' })).toBeInTheDocument()
  })

  it('takes a refused Save back and says so', async () => {
    server.use(http.put(`*${PATHS.listingSave}`, () => failure(403, 'forbidden')))
    open()
    const button = await screen.findByRole('button', { name: /^Save .*Listing p1/ })
    await userEvent.click(button)
    expect(await screen.findByText('Could not save. Try again.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /^Save .*Listing p1/ })).toHaveAttribute('aria-pressed', 'false'))
  })

  it('says the save could not be removed when an unsave is refused', async () => {
    pages = () => ({ items: [card('p1', {}, { viewerSaved: true })], nextCursor: null })
    server.use(http.delete(`*${PATHS.listingSave}`, () => failure(403, 'forbidden')))
    open()
    const button = await screen.findByRole('button', { name: /^Save .*Listing p1/ })
    expect(button).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(button)
    expect(await screen.findByText('Could not remove the save. Try again.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /^Save .*Listing p1/ })).toHaveAttribute('aria-pressed', 'true'))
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
    expect(screen.queryByRole('button', { name: 'Create a post' })).toBeNull()
  })

  it('says you have no listings on an empty My listings tab, with the link to the composer', async () => {
    pages = () => ({ items: [], nextCursor: null })
    open('/market?tab=mine')
    expect(await screen.findByText('You have no listings yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create a post' })).toBeInTheDocument()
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
