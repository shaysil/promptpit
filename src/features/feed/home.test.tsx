import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { matchesFilter } from '@shared/rules/feed.ts'
import { createHttpDataLayer, DataProvider } from '@/data'
import { ME, OTHER, PATHS, data, failure, page, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { FeedFilter, Post } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { HomePage } from './HomePage'

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
const repo = (name: string, liveUrl?: string) => ({ owner: 'o', name, url: `https://github.com/o/${name}`, ...(liveUrl ? { liveUrl } : {}) })
const prompt = (id: string, h: number, extra: Record<string, unknown> = {}) =>
  post(id, { type: 'prompt', prompt: `prompt of ${id}`, caption: `caption ${id}`, createdAt: hoursAgo(h), authorId: 'u2', ...extra } as Partial<Post>)
const note = (id: string, h: number, extra: Partial<Post> = {}) => post(id, { createdAt: hoursAgo(h), authorId: 'u2', ...extra })
const project = (id: string, h: number, liveUrl?: string) =>
  post(id, { type: 'link', url: `https://github.com/o/${id}`, repo: repo(id, liveUrl), createdAt: hoursAgo(h), authorId: 'u2' } as Partial<Post>)

let posts: Post[]
let friends: unknown[]
let seen: Seen[]
let queryClient: QueryClient
const original = window.matchMedia

function setWidth(px: number) {
  window.matchMedia = ((query: string) => ({
    matches: px >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

const feedHandler = http.get(`*${PATHS.feed}`, ({ request }) => {
  const filter = new URL(request.url).searchParams.get('filter') as FeedFilter
  const items = posts.filter((p) => matchesFilter(p, filter)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return data(page(items, { authors: { [ME.id]: ME, [OTHER.id]: OTHER } }) as never)
})

/** Every sentinel is in view as soon as it is watched. */
function sentinelsInView() {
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
}

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  setWidth(1280)
  posts = [prompt('p1', 1), prompt('p2', 2), prompt('p3', 3), prompt('p4', 4), note('n1', 5), project('app', 6, 'https://app.example'), project('lib', 7)]
  friends = [OTHER]
  server.use(
    ...sessionHandlers(),
    feedHandler,
    http.get(`*${PATHS.userFriends}`, () => data(friends as never)),
    http.get(`*${PATHS.user}`, () => data(OTHER as never)),
  )
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  window.matchMedia = original
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function open(path = '/') {
  queryClient = new QueryClient()
  const layer = createHttpDataLayer({ queryClient })
  const router = createMemoryRouter([{ path: '/', element: <HomePage /> }], { initialEntries: [path] })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <RouterProvider router={router} />
      </DataProvider>
    </QueryClientProvider>,
  )
  return router
}

/** A shelf once its authors have loaded. */
async function shelf(name: string) {
  const region = await screen.findByRole('region', { name })
  await waitFor(() => expect(region.querySelector('[data-slot="skeleton"]')).toBeNull())
  return region
}
const links = (el: HTMLElement) => within(el).getAllByRole('link', { name: /^Open the post/ }).map((a) => a.getAttribute('href'))

describe('shelves', () => {
  it('shows the three shelves, 3 prompts on desktop, and the rest in Latest posts', async () => {
    open()
    expect(links(await shelf('New prompts'))).toEqual(['/p/p1', '/p/p2', '/p/p3'])
    expect(links(await shelf('Latest posts'))).toEqual(['/p/p4', '/p/n1', '/p/app', '/p/lib'])
    const live = await shelf('Live this week')
    expect(within(live).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['app'])
    expect(within(live).getByRole('link', { name: 'View all: Live this week' })).toHaveAttribute('href', '/?filter=projects')
  })

  it('takes up to 6 prompts below 1024 px', async () => {
    setWidth(800)
    open()
    expect(links(await shelf('New prompts'))).toEqual(['/p/p1', '/p/p2', '/p/p3', '/p/p4'])
    expect(links(await shelf('Latest posts'))).not.toContain('/p/p4')
  })

  it('hides an empty shelf', async () => {
    posts = [note('n1', 1)]
    open()
    await shelf('Latest posts')
    expect(screen.queryByRole('region', { name: 'Live this week' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'New prompts' })).not.toBeInTheDocument()
  })

  it('takes the authors from the feed pages, with no request per author', async () => {
    open()
    await shelf('Latest posts')
    await shelf('New prompts')
    expect(seen.filter((s) => s.path.startsWith(`${PATHS.users}/`))).toEqual([])
  })

  it('opens the live app in a new tab', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Open live app' }))
    expect(opened).toHaveBeenCalledWith('https://app.example', '_blank', 'noopener,noreferrer')
  })

  it('likes a prompt from its card', async () => {
    server.use(http.put(`*${PATHS.postLike}`, () => data({ liked: true, likeCount: 1 })))
    open()
    const card = (await shelf('New prompts')).querySelector('[data-slot="prompt-card"]') as HTMLElement
    await userEvent.click(within(card).getByRole('button', { name: 'Like' }))
    await waitFor(() => expect(seen.some((s) => s.method === 'PUT' && s.path === PATHS.postLike.replace(':id', 'p1'))).toBe(true))
    expect(within(card).getByRole('button', { name: 'Like, 1 like' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('tabs and filters', () => {
  it('keeps the tab and filter in the URL', async () => {
    const router = open()
    await shelf('Latest posts')
    await userEvent.click(screen.getByRole('link', { name: 'Friends' }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=friends'))
    await userEvent.click(screen.getByRole('link', { name: 'Prompts' }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=friends&filter=prompts'))
    await waitFor(() => expect(seen.some((s) => s.path.includes('tab=friends&filter=prompts'))).toBe(true))
  })

  it('the prompts filter shows only prompt cards', async () => {
    open('/?filter=prompts')
    await waitFor(() => expect(document.querySelectorAll('[data-slot="prompt-card"]')).toHaveLength(4))
    expect(document.querySelector('[data-slot="large-tile"], [data-slot="post-row"]')).toBeNull()
  })

  it('the projects filter shows tiles, with View code where there is no live app', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    open('/?filter=projects')
    await userEvent.click(await screen.findByRole('button', { name: 'View code' }))
    expect(opened).toHaveBeenCalledWith('https://github.com/o/lib', '_blank', 'noopener,noreferrer')
    expect(document.querySelectorAll('[data-slot="large-tile"]')).toHaveLength(2)
  })

  it('phones filter from a pill menu', async () => {
    setWidth(390)
    const router = open()
    await userEvent.click(screen.getByRole('button', { name: 'Filter: All posts' }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Projects' }))
    await waitFor(() => expect(router.state.location.search).toBe('?filter=projects'))
  })
})

describe('states', () => {
  it('shows skeletons while loading', async () => {
    server.use(http.get(`*${PATHS.feed}`, () => delay('infinite')))
    open()
    expect(await screen.findByRole('status', { name: 'Loading posts' })).toBeInTheDocument()
  })

  it('offers Retry when the feed fails', async () => {
    server.use(http.get(`*${PATHS.feed}`, () => failure(400, 'invalid')))
    open()
    const retry = await screen.findByRole('button', { name: 'Retry' })
    server.use(feedHandler)
    await userEvent.click(retry)
    await shelf('Latest posts')
  })

  it('offline shows the offline state and no cards', async () => {
    open()
    await shelf('Latest posts')
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText("You're offline")).toBeInTheDocument()
    expect(document.querySelector('[data-slot="prompt-card"], [data-slot="post-row"]')).toBeNull()
  })

  it('an empty Friends tab with no friends links to People', async () => {
    posts = []
    friends = []
    open('/?tab=friends')
    expect(await screen.findByRole('link', { name: 'Find people' })).toHaveAttribute('href', '/people')
  })

  it('a filter with no results offers to clear it', async () => {
    posts = [note('n1', 1)]
    open('/?filter=prompts')
    expect(await screen.findByRole('link', { name: 'Clear filter' })).toHaveAttribute('href', '/')
  })
})

describe('new posts and more posts', () => {
  const refresh = () => act(() => queryClient.invalidateQueries({ queryKey: ['feed'] }))

  it("holds others' new posts behind the pill, and shows your own at once", async () => {
    const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    open()
    await shelf('Latest posts')
    posts = [note('theirs', 0), note('mine', 0, { authorId: ME.id }), ...posts]
    await refresh()
    const pill = await screen.findByRole('button', { name: 'New post (1)' })
    expect(links(await shelf('Latest posts'))).toContain('/p/mine')
    expect(links(await shelf('Latest posts'))).not.toContain('/p/theirs')
    await userEvent.click(pill)
    expect(links(await shelf('Latest posts'))).toContain('/p/theirs')
    expect(scrolled).toHaveBeenCalledWith({ top: 0 })
  })

  const pill = () => screen.findByRole('button', { name: /^New posts? \(\d+\)$/ })
  const newer = note('newer', 1) // one object: a poll must find the same time again
  const pages = (older: () => Response) =>
    http.get(`*${PATHS.feed}`, ({ request }) => {
      const query = new URL(request.url).searchParams
      if (query.get('filter') !== 'all') return data(page([]) as never)
      if (query.has('before')) return older()
      return data(page([newer], { hasMore: true, nextCursor: 'c1' }) as never)
    })
  const nextPageReads = () => seen.filter((s) => s.path.includes('before=')).length

  it('moves focus to the Latest posts heading when the pill is used', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    open()
    await shelf('Latest posts')
    posts = [note('theirs', 0), ...posts]
    await refresh()
    await userEvent.click(await pill())
    expect(screen.getByRole('heading', { level: 2, name: 'Latest posts' })).toHaveFocus()
  })

  it("holds another's new prompt out of New prompts until the pill is used", async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    open()
    await shelf('New prompts')
    posts = [prompt('fresh', 0), ...posts]
    await refresh()
    const button = await pill()
    expect(links(await shelf('New prompts'))).toEqual(['/p/p1', '/p/p2', '/p/p3'])
    expect(links(await shelf('Latest posts'))).not.toContain('/p/fresh')
    await userEvent.click(button)
    expect(links(await shelf('New prompts'))).toEqual(['/p/fresh', '/p/p1', '/p/p2'])
  })

  it('compares times, not text: a post half a second newer is new', async () => {
    const at = (time: string) => new Date().toISOString().slice(0, 11) + time
    posts = [note('shown', 0, { createdAt: at('00:00:00Z') })]
    open()
    await shelf('Latest posts')
    posts = [note('later', 0, { createdAt: at('00:00:00.500Z') }), ...posts]
    server.use(http.get(`*${PATHS.feed}`, () => data(page(posts) as never)))
    await refresh()
    expect(await pill()).toHaveTextContent('New post (1)')
  })

  it('holds new posts behind the pill when the first page was empty', async () => {
    posts = []
    open()
    await screen.findByText(en.feed.empty.all)
    posts = [note('first', 0)]
    await refresh()
    expect(await pill()).toHaveTextContent('New post (1)')
    expect(screen.queryByRole('region', { name: 'Latest posts' })).not.toBeInTheDocument()
  })

  it('loads the next page when the end of the list comes near', async () => {
    sentinelsInView()
    server.use(pages(() => data(page([note('older', 9)]) as never)))
    open()
    await waitFor(async () => expect(links(await shelf('Latest posts'))).toEqual(['/p/newer', '/p/older']))
  })

  it('a failed next page offers Retry and is not asked for again by itself', async () => {
    sentinelsInView()
    server.use(pages(() => failure(400, 'invalid')))
    open()
    const retry = await screen.findByRole('button', { name: 'Retry' })
    // A poll of the first page must not clear the failure and so ask again.
    await act(() => queryClient.refetchQueries({ queryKey: ['feedHead', 'everyone', 'all'] }))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(nextPageReads()).toBe(1)
    expect(links(await shelf('Latest posts'))).toEqual(['/p/newer'])

    server.use(pages(() => data(page([note('older', 9)]) as never)))
    await userEvent.click(retry)
    await waitFor(async () => expect(links(await shelf('Latest posts'))).toEqual(['/p/newer', '/p/older']))
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(nextPageReads()).toBe(2)
  })

  const projectPages = (firstAgeHours: number) =>
    http.get(`*${PATHS.feed}`, ({ request }) => {
      const query = new URL(request.url).searchParams
      if (query.get('filter') !== 'projects') return data(page([note('n1', 1)]) as never)
      if (query.has('before')) return data(page([project('app', firstAgeHours + 1, 'https://app.example')]) as never)
      return data(page([project('lib', firstAgeHours)], { hasMore: true, nextCursor: 'c1' }) as never)
    })

  it('loads more projects for Live this week while they are still inside the 7 days', async () => {
    server.use(projectPages(2))
    open()
    const live = await shelf('Live this week')
    expect(within(live).getByRole('heading', { level: 3 })).toHaveTextContent('app')
    expect(nextPageReads()).toBe(1)
  })

  it('does not load more projects once they are older than 7 days', async () => {
    server.use(projectPages(8 * 24))
    open()
    await shelf('Latest posts')
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(nextPageReads()).toBe(0)
  })
})

describe('Hebrew', () => {
  afterAll(() => initI18n('en'))

  it('names the shelves in Hebrew and keeps the prompt LTR', async () => {
    await initI18n('he')
    open()
    expect(await shelf('פרומפטים חדשים')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'כולם' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('prompt of p1')).toHaveAttribute('dir', 'ltr')
  })

  it('counts two new posts with the dual form', async () => {
    await initI18n('he')
    open()
    await shelf('פרומפטים חדשים')
    posts = [note('a', 0), note('b', 0), ...posts]
    await act(() => queryClient.invalidateQueries({ queryKey: ['feed'] }))
    const name = he.feed.newPosts_two.replace('{{count}}', '2')
    expect(await screen.findByRole('button', { name })).toBeInTheDocument()
  })
})
