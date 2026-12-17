// "Popular in the market" in the home side column (MK-spec §6): up to 3 listings, hidden when there are none.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { http } from 'msw/http'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MARKET_ROUTES, type ListingWire, type MarketCardWire } from '@shared/market-api.ts'
import { createHttpDataLayer, DataProvider } from '@/data'
import { OTHER, PATHS, data, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import i18n, { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { SideColumn } from './SideColumn'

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
const card = (postId: string, extra: Partial<ListingWire> = {}): MarketCardWire => ({
  postId,
  type: 'prompt',
  listing: listing(postId, extra),
  author: { ...OTHER, displayName: 'Omar Haddad' },
})

let cards: MarketCardWire[]
let seen: Seen[]
beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  cards = []
  seen = record()
  server.use(
    ...sessionHandlers(),
    http.get(`*${MARKET_ROUTES.marketPopular()}`, () => data(cards as never)),
    http.get(`*${PATHS.feed}`, () => data({ items: [], nextCursor: null } as never)),
    http.get(`*${PATHS.friendSuggestions}`, () => data([] as never)),
  )
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
})

function mount() {
  const queryClient = new QueryClient()
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient, demoEnabled: false })}>
        <MemoryRouter>
          <SideColumn />
        </MemoryRouter>
      </DataProvider>
    </QueryClientProvider>,
  )
}

describe('Popular in the market', () => {
  it('shows three rows with title, author and rating, and a link to the market sorted by saved', async () => {
    cards = [
      card('p1', { title: 'React hooks pack', ratingCount: 4, ratingSum: 18 }),
      card('p2', { title: 'שלום עולם', ratingCount: 1, ratingSum: 5 }),
      card('p3', { title: 'CLAUDE.md starter' }),
    ]
    mount()
    const region = await screen.findByRole('region', { name: en.feed.side.popular })
    const links = within(region).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/p/p1', '/p/p2', '/p/p3', '/market?sort=saved'])
    expect(within(region).getByText('React hooks pack')).toBeInTheDocument()
    expect(within(region).getAllByText(/Omar/)).toHaveLength(3)
    expect(within(region).getByText('שלום עולם')).toHaveAttribute('dir', 'rtl')
    expect(within(region).getByText(/Average rating 4\.5 out of 5/)).toBeInTheDocument()
    expect(within(region).getByText('New · 1 rating')).toBeInTheDocument()
    expect(within(region).getByText(en.feed.side.popularNew)).toBeInTheDocument()
    expect(within(region).getByRole('link', { name: en.feed.side.seeMarket })).toBeInTheDocument()
  })

  it('keeps "New" under 3 ratings and adds the count for 1 and 2', async () => {
    cards = [
      card('p1', { ratingCount: 0 }),
      card('p2', { ratingCount: 1, ratingSum: 5 }),
      card('p3', { ratingCount: 2, ratingSum: 9 }),
    ]
    mount()
    const region = await screen.findByRole('region', { name: en.feed.side.popular })
    expect(within(region).getByText('New')).toBeInTheDocument()
    expect(within(region).getByText('New · 1 rating')).toBeInTheDocument()
    expect(within(region).getByText('New · 2 ratings')).toBeInTheDocument()
  })

  it('says the count in Hebrew with the one, two and other forms', async () => {
    await i18n.changeLanguage('he')
    try {
      cards = [
        card('p1', { ratingCount: 0 }),
        card('p2', { ratingCount: 1, ratingSum: 5 }),
        card('p3', { ratingCount: 2, ratingSum: 9 }),
      ]
      mount()
      const region = await screen.findByRole('region', { name: 'פופולרי בשוק' })
      expect(within(region).getByText('חדש')).toBeInTheDocument()
      expect(within(region).getByText('חדש · דירוג אחד')).toBeInTheDocument()
      expect(within(region).getByText('חדש · שני דירוגים')).toBeInTheDocument()
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('is hidden when the market has no listings, and so is the column', async () => {
    mount()
    await expect.poll(() => seen.some((s) => s.path.includes(MARKET_ROUTES.marketPopular()))).toBe(true)
    expect(screen.queryByRole('region', { name: en.feed.side.popular })).toBeNull()
    expect(screen.queryByRole('complementary')).toBeNull()
  })
})
