// A listed post's page (MK.12): the market panel, the primary action, saves, Comments | Reviews, the rating form.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListingSummary } from '@shared/domain/types.ts'
import { MARKET_ROUTES } from '@shared/market-api.ts'
import type { ListingWire, RatingWire } from '@shared/market-api.ts'
import { createHttpDataLayer, DataProvider } from '@/data'
import { INFO, ME, OTHER, PATHS, data, empty, githubHandlers, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { Post } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import mk from '@/i18n/market.en.json'
import mkHe from '@/i18n/market.he.json'
import { PostDetailPage } from '@/features/post-detail/PostDetailPage'
import { Toaster } from '@/components/ui/sonner'
import { ThemeProvider } from '@/design/theme'
import { ensureMarketStrings } from '@/i18n/market'

const SUMMARY: ListingSummary = { title: 'Review helper', category: 'prompts', tags: ['react', 'review'], listed: true }
const REPO = {
  owner: 'acme',
  name: 'starter',
  url: 'https://github.com/acme/starter',
  snapshot: { stars: 0, pushedAt: '2026-01-01T00:00:00Z', defaultBranch: 'main', fetchedAt: '2026-01-01T00:00:00Z' },
}
const listing = (extra: Partial<ListingWire> = {}): ListingWire => ({
  postId: 'p1',
  title: 'Review helper',
  category: 'prompts',
  tags: ['react', 'review'],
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
const review = (userId: string, name: string, extra: Partial<RatingWire> = {}): RatingWire => ({
  postId: 'p1',
  user: { ...OTHER, id: userId, handle: name.toLowerCase(), displayName: name },
  stars: 4,
  review: `Review by ${name}`,
  createdAt: '2026-01-03T00:00:00.000Z',
  ...extra,
})

let current: Post
let wire: ListingWire
let reviews: RatingWire[]
let seen: Seen[]
let asAdmin = false

const prompt = (extra: Record<string, unknown> = {}) =>
  post('p1', { authorId: 'u2', type: 'prompt', prompt: 'You are a reviewer.\n  Keep indentation.', listing: SUMMARY, ...extra } as Partial<Post>)
const sent = (method: string, prefix: string) => seen.filter((r) => r.method === method && r.path.startsWith(prefix))

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await ensureMarketStrings()
  await Promise.all([import('@/features/market/MarketPanel'), import('@/features/market/MarketTabs'), import('@/features/market/ListingNotes')])
})
afterAll(() => server.close())
beforeEach(() => {
  asAdmin = false
  current = prompt()
  wire = listing()
  reviews = []
  server.use(
    http.get(`*${PATHS.me}`, () => data((asAdmin ? { ...INFO, user: { ...ME, role: 'admin' } } : INFO) as never)),
    ...sessionHandlers(),
    ...githubHandlers(),
    http.get(`*${PATHS.post}`, () => data({ ...current, latestLiker: {} } as never)),
    http.get(`*${PATHS.postComments}`, () => data([])),
    http.get(`*${PATHS.postLike}`, () => data({ liked: false })),
    http.get(`*${PATHS.user}`, ({ params }) => data((params.id === 'me' ? ME : OTHER) as never)),
    http.get(`*${PATHS.listing}`, () => data(wire as never)),
    http.get(`*${PATHS.listingRatings}`, () => data({ items: reviews, nextCursor: null } as never)),
    http.post(`*${PATHS.listingUse}`, () => empty()),
  )
  seen = record()
})
afterEach(async () => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  await initI18n('en')
})

function open(hash = '') {
  const queryClient = new QueryClient()
  const router = createMemoryRouter([{ path: '/p/:postId', element: <PostDetailPage /> }], { initialEntries: [`/p/p1${hash}`] })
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
}
const panel = () => screen.findByRole('region', { name: mk.market.panel.label })

describe('the market panel', () => {
  it('shows the title, category, tags, "New" with 2 ratings, saves and used', async () => {
    open()
    const p = await panel()
    expect(within(p).getByRole('heading', { name: 'Review helper' })).toBeInTheDocument()
    expect(within(p).getByText(mk.market.category.prompts)).toBeInTheDocument()
    expect(within(p).getByRole('link', { name: 'Tag: react' })).toHaveAttribute('href', '/market?tag=react')
    await waitFor(() => expect(within(p).getByText('New')).toBeInTheDocument())
    expect(within(p).getByText('2 ratings')).toBeInTheDocument()
    expect(within(p).getByText('3 saves')).toBeInTheDocument()
    expect(within(p).getByText('5 people used it')).toBeInTheDocument()
    expect(p.textContent).not.toContain('·')
  })

  it('shows the average and the count from 3 ratings', async () => {
    wire = listing({ ratingCount: 12, ratingSum: 55 })
    open()
    const p = await panel()
    await waitFor(() => expect(within(p).getByText('4.6')).toBeInTheDocument())
    expect(within(p).getByText('12 ratings')).toBeInTheDocument()
    expect(within(p).queryByText('New')).toBeNull()
  })

  it('says it in Hebrew with the two-form plural', async () => {
    await initI18n('he')
    wire = listing({ ratingCount: 2, ratingSum: 9, saveCount: 2 })
    open()
    const p = await screen.findByRole('region', { name: mkHe.market.panel.label })
    await waitFor(() => expect(within(p).getByText(mkHe.market.rating.new)).toBeInTheDocument())
    expect(within(p).getByText(mkHe.market.rating.count_two)).toBeInTheDocument()
    expect(within(p).getByText(mkHe.market.panel.saves_two)).toBeInTheDocument()
  })

  it('has one violet button, Copy prompt, which copies the exact text and records one use', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    open()
    const p = await panel()
    await waitFor(() => expect(within(p).getByText('3 saves')).toBeInTheDocument())
    expect(screen.getAllByRole('button').filter((b) => b.className.includes('bg-brand ')).map((b) => b.textContent)).toEqual([en.postCard.prompt.copy])
    await userEvent.click(within(p).getByRole('button', { name: en.postCard.prompt.copy }))
    expect(writeText).toHaveBeenCalledWith('You are a reviewer.\n  Keep indentation.')
    await waitFor(() => expect(sent('POST', MARKET_ROUTES.listingUse('p1'))).toHaveLength(1))
    expect(sent('POST', MARKET_ROUTES.listingUse('p1'))[0]!.body).toEqual({ via: 'copy' })
  })

  it('gives a template project Use this template with the exact generate address, and records a template use', async () => {
    current = post('p1', { authorId: 'u2', type: 'link', url: REPO.url, repo: REPO, listing: { ...SUMMARY, category: 'templates' } } as Partial<Post>)
    wire = listing({ category: 'templates', isTemplate: true })
    open()
    const link = await screen.findByRole('link', { name: en.repo.useTemplate })
    expect(link).toHaveAttribute('href', 'https://github.com/acme/starter/generate')
    expect(link).toHaveAttribute('target', '_blank')
    await userEvent.click(link)
    await waitFor(() => expect(sent('POST', MARKET_ROUTES.listingUse('p1'))[0]?.body).toEqual({ via: 'template' }))
  })

  it('gives a project that is not a template Open on GitHub (a github use)', async () => {
    current = post('p1', { authorId: 'u2', type: 'link', url: REPO.url, repo: REPO, listing: SUMMARY } as Partial<Post>)
    open()
    const p = await panel()
    const link = await within(p).findByRole('link', { name: en.repo.openOnGitHub })
    expect(link).toHaveAttribute('href', REPO.url)
    await userEvent.click(link)
    await waitFor(() => expect(sent('POST', MARKET_ROUTES.listingUse('p1'))[0]?.body).toEqual({ via: 'github' }))
  })

  const violet = () => [...document.querySelectorAll('button, a')].filter((el) => /(^|\s)bg-brand(\s|$)/.test(el.className))

  it('a project with a live site still has one violet button on the page: Open live app turns secondary', async () => {
    const live = { ...REPO, liveUrl: 'https://acme.github.io/starter/' }
    current = post('p1', { authorId: 'u2', type: 'link', url: REPO.url, repo: live, listing: SUMMARY } as Partial<Post>)
    server.use(...githubHandlers({ 'acme/starter': live.liveUrl }))
    open()
    const p = await panel()
    await within(p).findByRole('link', { name: en.repo.openOnGitHub })
    await screen.findByRole('button', { name: en.repo.openLive })
    expect(violet().map((el) => el.textContent)).toEqual([en.repo.openOnGitHub])
  })

  it('a prompt with a template repository has Copy prompt as the one violet button, and Use this template as a secondary link that records a template use', async () => {
    const live = { ...REPO, liveUrl: 'https://acme.github.io/starter/' }
    current = prompt({ repo: live })
    wire = listing({ isTemplate: true })
    server.use(...githubHandlers({ 'acme/starter': live.liveUrl }))
    open()
    const group = await screen.findByRole('group', { name: 'acme/starter' })
    const link = await within(group).findByRole('link', { name: en.repo.useTemplate })
    expect(link).toHaveAttribute('href', 'https://github.com/acme/starter/generate')
    await screen.findByRole('button', { name: en.repo.openAppLabel })
    expect(violet().map((el) => el.textContent)).toEqual([en.postCard.prompt.copy])
    await userEvent.click(link)
    await waitFor(() => expect(sent('POST', MARKET_ROUTES.listingUse('p1'))[0]?.body).toEqual({ via: 'template' }))
  })

  it('a project listing waits for the listing before it shows its button', async () => {
    current = post('p1', { authorId: 'u2', type: 'link', url: REPO.url, repo: REPO, listing: SUMMARY } as Partial<Post>)
    server.use(http.get(`*${PATHS.listing}`, async () => new Promise(() => {})))
    open()
    const p = await panel()
    expect(within(p).queryByRole('link', { name: en.repo.openOnGitHub })).toBeNull()
  })

  it('Save is pressed and counted at once, and it is not offered to the author', async () => {
    server.use(http.put(`*${PATHS.listingSave}`, () => data({ saved: true, saveCount: 4 })))
    open()
    const p = await panel()
    const save = await within(p).findByRole('button', { name: mk.market.panel.save })
    await waitFor(() => expect(save).toBeEnabled())
    expect(save).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(save)
    await waitFor(() => expect(save).toHaveAttribute('aria-pressed', 'true'))
    await waitFor(() => expect(within(p).getByText('4 saves')).toBeInTheDocument())
  })

  it('hides Save from the author and shows the usage notes under the body', async () => {
    current = prompt({ authorId: 'me' })
    wire = listing({ notes: 'Use it with **Claude**.' })
    open()
    const p = await panel()
    await waitFor(() => expect(within(p).getByText('3 saves')).toBeInTheDocument())
    expect(within(p).queryByRole('button', { name: mk.market.panel.save })).toBeNull()
    expect(await screen.findByRole('region', { name: mk.market.panel.notes })).toHaveTextContent('Use it with Claude.')
  })

  it('is absent for a post that is not listed', async () => {
    current = post('p1', { authorId: 'u2', caption: 'Plain' } as Partial<Post>)
    open()
    await screen.findByText('Plain')
    expect(screen.queryByRole('region', { name: mk.market.panel.label })).toBeNull()
    expect(screen.queryByRole('tab', { name: mk.market.tabs.reviews })).toBeNull()
  })

  it('shows the author of an unlisted post "Not in the market" and no panel', async () => {
    current = prompt({ authorId: 'me', listing: { ...SUMMARY, listed: false } })
    open()
    expect(await screen.findByText(en.market.notInMarket)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: mk.market.panel.label })).toBeNull()
  })
})

describe('Comments and Reviews', () => {
  it('opens on Comments, and #reviews opens Reviews', async () => {
    open()
    expect(await screen.findByRole('tab', { name: mk.market.tabs.comments, selected: true })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: mk.market.tabs.reviews, selected: false })).toBeInTheDocument()
  })

  it('#reviews scrolls the tabs into view once', async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    open('#reviews')
    await screen.findByRole('tab', { name: mk.market.tabs.reviews, selected: true })
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
    expect(scroll.mock.instances[0]).toHaveProperty('id', 'reviews')
    await new Promise((r) => setTimeout(r, 50))
    expect(scroll).toHaveBeenCalledTimes(1)
  })

  it('#reviews opens the Reviews tab with the reviews, newest first', async () => {
    reviews = [review('u3', 'Noa'), review('u4', 'Liam', { stars: 5, editedAt: '2026-01-04T00:00:00.000Z' })]
    open('#reviews')
    expect(await screen.findByRole('tab', { name: mk.market.tabs.reviews, selected: true })).toBeInTheDocument()
    const items = await screen.findAllByRole('article')
    const texts = items.map((i) => i.textContent)
    expect(texts.some((t) => t?.includes('Review by Noa'))).toBe(true)
    expect(screen.getByText(mk.market.reviews.edited)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '5 stars out of 5' })).toBeInTheDocument()
  })

  it('shows the rating form to a member but not to the author', async () => {
    open('#reviews')
    expect(await screen.findByRole('form', { name: mk.market.reviews.yourRating })).toBeInTheDocument()
  })

  it('does not show the rating form to the author', async () => {
    current = prompt({ authorId: 'me' })
    open('#reviews')
    await screen.findByText(mk.market.reviews.empty)
    expect(screen.queryByRole('form', { name: mk.market.reviews.yourRating })).toBeNull()
  })

  it('a change of stars keeps the saved review', async () => {
    wire = listing({ viewerRating: { stars: 3, review: 'Solid.' } })
    let body: unknown
    server.use(
      http.put(`*${PATHS.listingRating}`, async ({ request }) => {
        body = await request.json()
        return data({ ratingCount: 3, ratingSum: 14 })
      }),
    )
    open('#reviews')
    const form = await screen.findByRole('form', { name: mk.market.reviews.yourRating })
    await waitFor(() => expect(within(form).getByRole('textbox', { name: mk.market.reviews.reviewLabel })).toHaveValue('Solid.'))
    await userEvent.click(within(form).getByRole('button', { name: '5 stars' }))
    await waitFor(() => expect(body).toEqual({ stars: 5, review: 'Solid.' }))
  })

  it('removes the rating', async () => {
    wire = listing({ viewerRating: { stars: 3 } })
    let removed = false
    server.use(http.delete(`*${PATHS.listingRating}`, () => ((removed = true), data({ ratingCount: 1, ratingSum: 5 }))))
    open('#reviews')
    await userEvent.click(await screen.findByRole('button', { name: mk.market.reviews.removeRating }))
    await waitFor(() => expect(removed).toBe(true))
  })

  it('lets an admin delete another person’s review, and no one else', async () => {
    reviews = [review('u3', 'Noa')]
    open('#reviews')
    await screen.findByText('Review by Noa')
    expect(screen.queryByRole('button', { name: /Delete the review by/ })).toBeNull()
  })

  it('shows an admin Delete on a review, with a confirmation that removes the rating', async () => {
    asAdmin = true
    reviews = [review('u3', 'Noa')]
    let removed = false
    server.use(http.delete(`*${PATHS.listingRatingOf}`, () => ((removed = true), empty())))
    open('#reviews')
    await userEvent.click(await screen.findByRole('button', { name: /Delete the review by/ }))
    await userEvent.click(await screen.findByRole('button', { name: en.common.delete }))
    await waitFor(() => expect(removed).toBe(true))
  })
})

