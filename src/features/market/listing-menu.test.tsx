// Listing a post from its card (MK.12): the more menu, the dialog (`?view=listing&post=<id>`), removing it, the feed chip, and
// the uses a listed card records.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListingSummary } from '@shared/domain/types.ts'
import { MARKET_ROUTES } from '@shared/market-api.ts'
import type { ListingWire } from '@shared/market-api.ts'
import { OverlayHost } from '@/app/OverlayHost'
import { Toaster } from '@/components/ui/sonner'
import { createHttpDataLayer, DataProvider } from '@/data'
import { ME, OTHER, PATHS, data, empty, failure, githubHandlers, page, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { Post } from '@/data/types'
import { ThemeProvider } from '@/design/theme'
import { PostFeed } from '@/features/feed/PostFeed'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { ensureMarketStrings } from '@/i18n/market'
import mk from '@/i18n/market.en.json'

const LISTED: ListingSummary = { title: 'Review helper', category: 'prompts', tags: ['react'], listed: true }
const REPO = { owner: 'o', name: 'app', url: 'https://github.com/o/app' }
const wire = (extra: Partial<ListingWire> = {}): ListingWire => ({
  postId: 'p1',
  title: 'Review helper',
  category: 'prompts',
  tags: ['react'],
  notes: 'Use it well.',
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

let posts: Post[]
let seen: Seen[]
const sent = (method: string, prefix: string) => seen.filter((r) => r.method === method && r.path.startsWith(prefix))
const mine = (extra: Record<string, unknown> = {}) => post('p1', { type: 'prompt', prompt: 'You are a reviewer.', caption: 'My prompt', ...extra } as Partial<Post>)

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await ensureMarketStrings()
  await Promise.all([import('@/features/post-card/PostMenuPopup'), import('@/components/ConfirmDialog'), import('@/features/market/ListingDialog')])
})
afterAll(() => server.close())
beforeEach(() => {
  posts = [mine(), post('p2', { authorId: 'u2', type: 'prompt', prompt: 'Theirs', caption: 'Not mine' } as Partial<Post>)]
  server.use(
    ...sessionHandlers(),
    ...githubHandlers(),
    http.get(`*${PATHS.feed}`, () => data(page(posts, { authors: { me: ME, u2: OTHER } }) as never)),
    http.get(`*${PATHS.post}`, ({ params }) => data({ ...posts.find((p) => p.id === params.id)!, latestLiker: {} } as never)),
    http.get(`*${PATHS.postLike}`, () => data({ liked: false })),
    http.get(`*${PATHS.user}`, ({ params }) => data((params.id === 'me' ? ME : OTHER) as never)),
    http.get(`*${PATHS.models}`, () => data([])),
    http.get(`*${PATHS.listing}`, () => data(wire() as never)),
    http.get(`*${PATHS.marketTags}`, () => data([])),
    http.post(`*${PATHS.listingUse}`, () => empty()),
  )
  seen = record()
})
afterEach(() => {
  toast.dismiss()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

function open() {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <Outlet />
            <OverlayHost />
          </>
        ),
        children: [{ path: '/', element: <PostFeed tab="everyone" filter="all" /> }],
      },
    ],
    { initialEntries: ['/?tab=everyone'] },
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
const card = async (text: string) => (await screen.findByText(text)).closest('article')!
const items = async (text: string) => {
  await userEvent.click(within(await card(text)).getByRole('button', { name: en.post.more }))
  return (await screen.findAllByRole('menuitem')).map((item) => item.textContent)
}
async function choose(name: string, text = 'My prompt') {
  await userEvent.click(within(await card(text)).getByRole('button', { name: en.post.more }))
  await userEvent.click(await screen.findByRole('menuitem', { name }))
}

describe('the more menu', () => {
  it('offers only the author List in the market on a prompt, and nothing of the market on another person’s post', async () => {
    open()
    expect(await items('Not mine')).toEqual([en.post.share])
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(await items('My prompt')).toEqual([en.post.edit, en.post.listInMarket, en.post.share, en.post.delete])
  })

  it('offers no market item on a text post, nor on a link without a repository', async () => {
    posts = [post('p1', { caption: 'Just words' }), post('p3', { type: 'link', url: 'https://example.com/a', caption: 'A link' } as Partial<Post>)]
    open()
    expect(await items('Just words')).toEqual([en.post.edit, en.post.share, en.post.delete])
  })

  it('offers a listed post Edit listing and Remove from the market', async () => {
    posts = [mine({ listing: LISTED })]
    open()
    expect(await items('My prompt')).toEqual([en.post.edit, en.post.editListing, en.post.unlist, en.post.share, en.post.delete])
  })

  it('offers an unlisted post List in the market again (not Remove)', async () => {
    posts = [mine({ listing: { ...LISTED, listed: false } })]
    open()
    expect(await items('My prompt')).toEqual([en.post.edit, en.post.listInMarket, en.post.share, en.post.delete])
  })
})

describe('the listing dialog', () => {
  async function fill(router: ReturnType<typeof open>) {
    await choose(en.post.listInMarket)
    const dialog = await screen.findByRole('dialog', { name: mk.market.listing.titleNew })
    expect(router.state.location.search).toBe('?tab=everyone&view=listing&post=p1')
    await userEvent.type(await within(dialog).findByRole('textbox', { name: mk.composer.listing.title }), 'Review helper')
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: mk.composer.listing.category }), 'prompts')
    return dialog
  }

  it('lists the post with the typed fields and closes', async () => {
    let body: unknown
    server.use(
      http.put(`*${PATHS.postListing}`, async ({ request }) => {
        body = await request.json()
        return data(wire() as never)
      }),
    )
    const router = open()
    const dialog = await fill(router)
    const submit = within(dialog).getByRole('button', { name: mk.market.listing.submitNew })
    await waitFor(() => expect(submit).toBeEnabled())
    await userEvent.click(submit)
    await waitFor(() => expect(body).toEqual({ title: 'Review helper', category: 'prompts', tags: [] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.search).toBe('?tab=everyone')
  })

  it('keeps List it disabled until the title and the category are there', async () => {
    const router = open()
    await choose(en.post.listInMarket)
    const dialog = await screen.findByRole('dialog', { name: mk.market.listing.titleNew })
    expect(await within(dialog).findByRole('button', { name: mk.market.listing.submitNew })).toBeDisabled()
    router.navigate(-1)
  })

  it('Escape closes the dialog and the focus goes back to the card\'s More options button (SPEC §10.1)', async () => {
    open()
    await choose(en.post.listInMarket)
    await screen.findByRole('dialog', { name: mk.market.listing.titleNew })
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.getAllByRole('button', { name: en.post.more })[0]).toHaveFocus())
  })

  it('Back closes the dialog and leaves the page', async () => {
    const router = open()
    await choose(en.post.listInMarket)
    await screen.findByRole('dialog', { name: mk.market.listing.titleNew })
    await router.navigate(-1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.search).toBe('?tab=everyone')
  })

  it('fills the form from the listing when editing, and saves a changed title', async () => {
    posts = [mine({ listing: LISTED })]
    let body: unknown
    server.use(
      http.put(`*${PATHS.postListing}`, async ({ request }) => {
        body = await request.json()
        return data(wire({ title: 'Better title' }) as never)
      }),
    )
    open()
    await choose(en.post.editListing)
    const dialog = await screen.findByRole('dialog', { name: mk.market.listing.titleEdit })
    const title = await within(dialog).findByRole('textbox', { name: mk.composer.listing.title })
    expect(title).toHaveValue('Review helper')
    expect(within(dialog).getByRole('textbox', { name: mk.composer.listing.notes })).toHaveValue('Use it well.')
    await userEvent.clear(title)
    await userEvent.type(title, 'Better title')
    await userEvent.click(within(dialog).getByRole('button', { name: mk.market.listing.submitEdit }))
    await waitFor(() => expect(body).toEqual({ title: 'Better title', category: 'prompts', tags: ['react'], notes: 'Use it well.' }))
  })

  it('does not open an empty form when the listing cannot be read: it offers a retry, and the form then has the saved fields', async () => {
    posts = [mine({ listing: LISTED })]
    let fail = true
    server.use(http.get(`*${PATHS.listing}`, () => (fail ? failure(500, 'server') : data(wire() as never))))
    open()
    await choose(en.post.editListing)
    const dialog = await screen.findByRole('dialog', { name: mk.market.listing.titleEdit })
    const retry = await within(dialog).findByRole('button', { name: en.states.retry })
    expect(within(dialog).queryByRole('textbox', { name: mk.composer.listing.title })).toBeNull()
    fail = false
    await userEvent.click(retry)
    expect(await within(dialog).findByRole('textbox', { name: mk.composer.listing.title })).toHaveValue('Review helper')
    expect(within(dialog).getByRole('textbox', { name: mk.composer.listing.notes })).toHaveValue('Use it well.')
  })

  it.each([
    ['conflict', 'post_changed', mk.market.listing.postChanged],
    ['rate_limited', 'listing_rate', mk.composer.error.listingRate],
    ['invalid_input', 'template_only', mk.market.listing.templateOnly],
  ])('says what went wrong on %s / %s and stays open', async (code, reason, message) => {
    server.use(http.put(`*${PATHS.postListing}`, () => failure(code === 'conflict' ? 409 : code === 'rate_limited' ? 429 : 400, code, reason)))
    const router = open()
    const dialog = await fill(router)
    await userEvent.click(within(dialog).getByRole('button', { name: mk.market.listing.submitNew }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

describe('Remove from the market', () => {
  it('asks first, keeps the post, and the card then reads Not in the market for its author', async () => {
    posts = [mine({ listing: LISTED })]
    server.use(
      http.delete(`*${PATHS.postListing}`, () => {
        posts = [mine({ listing: { ...LISTED, listed: false } })]
        return empty()
      }),
    )
    open()
    await choose(en.post.unlist)
    const dialog = await screen.findByRole('dialog', { name: en.post.unlistTitle })
    expect(sent('DELETE', MARKET_ROUTES.postListing('p1'))).toHaveLength(0)
    await userEvent.click(within(dialog).getByRole('button', { name: en.post.unlist }))
    await waitFor(() => expect(sent('DELETE', MARKET_ROUTES.postListing('p1'))).toHaveLength(1))
    expect(await screen.findByText(en.post.unlisted)).toBeInTheDocument()
    expect(seen.filter((r) => r.method === 'DELETE' && !r.path.endsWith('/listing'))).toHaveLength(0)
    await waitFor(() => expect(screen.getByText(en.market.notInMarket)).toBeInTheDocument())
    expect(screen.getByText('My prompt')).toBeInTheDocument()
  })
})

describe('the feed card of a listing', () => {
  it('shows the In the market chip, which opens the page, and the title', async () => {
    posts = [mine({ listing: LISTED }), posts[1]!]
    open()
    const c = await card('My prompt')
    const chip = within(c).getByRole('link', { name: en.market.inMarket })
    expect(chip).toHaveAttribute('href', '/p/p1')
    expect(within(c).getByText('Review helper')).toBeInTheDocument()
    expect(within(await card('Not mine')).queryByRole('link', { name: en.market.inMarket })).toBeNull()
  })

  it('Copy on a listed card records one copy use, and a plain card records none', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    posts = [mine({ listing: LISTED }), post('p4', { authorId: 'u2', type: 'prompt', prompt: 'Plain', caption: 'Plain card' } as Partial<Post>)]
    open()
    await userEvent.click(within(await card('My prompt')).getByRole('button', { name: en.postCard.prompt.copy }))
    await waitFor(() => expect(sent('POST', MARKET_ROUTES.listingUse('p1'))).toHaveLength(1))
    expect(sent('POST', MARKET_ROUTES.listingUse('p1'))[0]!.body).toEqual({ via: 'copy' })
    await userEvent.click(within(await card('Plain card')).getByRole('button', { name: en.postCard.prompt.copy }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2))
    expect(sent('POST', MARKET_ROUTES.listingUse('p4'))).toHaveLength(0)
  })

  it('View code on a listed project records a github use', async () => {
    posts = [post('p5', { authorId: 'u2', type: 'link', url: REPO.url, repo: REPO, caption: 'A project', listing: LISTED } as Partial<Post>)]
    open()
    await userEvent.click(await within(await card('A project')).findByRole('button', { name: en.repo.viewCode }))
    await waitFor(() => expect(sent('POST', MARKET_ROUTES.listingUse('p5'))).toHaveLength(1))
    expect(sent('POST', MARKET_ROUTES.listingUse('p5'))[0]!.body).toEqual({ via: 'github' })
  })
})
