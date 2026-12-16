import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MARKET_ROUTES } from '@shared/market-api.ts'
import { matchesFilter } from '@shared/rules/feed.ts'
import { AppLayout } from '@/app/layouts/AppLayout'
import { createHttpDataLayer, DataProvider, type PostCounts } from '@/data'
import { ME, OTHER, PATHS, data, failure, githubHandlers, page, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { FeedFilter, Post, User } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { HOME_HANDLE } from './home-handle'
import { HomePage } from './HomePage'

const addChen = 'Add friend: ' + isolate('Chen Wei')
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
const repo = (name: string, liveUrl?: string) => ({ owner: 'o', name, url: `https://github.com/o/${name}`, ...(liveUrl ? { liveUrl } : {}) })
const prompt = (id: string, h: number, extra: Record<string, unknown> = {}) =>
  post(id, { type: 'prompt', prompt: `prompt of ${id}`, createdAt: hoursAgo(h), authorId: 'u2', ...extra } as Partial<Post>)
const note = (id: string, h: number, extra: Partial<Post> = {}) => post(id, { createdAt: hoursAgo(h), authorId: 'u2', ...extra })
const project = (id: string, h: number, liveUrl?: string, name = id) =>
  post(id, { type: 'link', url: `https://github.com/o/${name}`, repo: repo(name, liveUrl), createdAt: hoursAgo(h), authorId: 'u2' } as Partial<Post>)
const person = (id: string, displayName: string): User => ({ ...OTHER, id, handle: id, displayName })

let posts: Post[]
let friends: User[]
let suggestions: User[]
let counts: PostCounts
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
  posts = [prompt('p1', 1), note('n1', 5), project('app', 6, 'https://app.example'), project('lib', 7)]
  friends = [OTHER]
  suggestions = []
  counts = { prompts: 5, projects: 2, posts: 6 }
  server.use(
    ...sessionHandlers(),
    ...githubHandlers(),
    feedHandler,
    http.get(`*${PATHS.userFriends}`, () => data(friends as never)),
    http.get(`*${PATHS.user}`, () => data(OTHER as never)),
    http.get(`*${PATHS.userPostCounts}`, () => data(counts)),
    http.get(`*${PATHS.friendSuggestions}`, () => data(suggestions as never)),
    http.get(`*${MARKET_ROUTES.marketPopular()}`, () => data([] as never)),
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
  const router = createMemoryRouter(
    [{ element: <AppLayout />, children: [{ path: '/', element: <HomePage />, handle: HOME_HANDLE }] }],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <RouterProvider router={router} />
      </DataProvider>
    </QueryClientProvider>,
  )
  return router
}

const cards = () => [...document.querySelectorAll<HTMLElement>('main [data-slot="post-card"]')]
/** The Pits on the page, not counting the one in the chat bubble (UX.6, from 1120 px), which is on every page. */
const pitsOnPage = () => [...document.querySelectorAll('svg[data-expression]')].filter((el) => !el.closest('[data-slot="chat-bubble"]'))
/** The ids of the posts on screen, top to bottom (each card's Comment link names its post). */
const shown = () => cards().map((card) => card.querySelector('[data-slot="action-bar"] a')!.getAttribute('href')!.slice('/p/'.length))
const loaded = () => waitFor(() => expect(cards().length).toBeGreaterThan(0))
const feedList = () => screen.getByRole('list', { name: 'Posts' })
const composerCard = () => screen.queryByRole('region', { name: 'Create a post' })
const liveRow = () => screen.queryByRole('link', { name: /went live this week/ })
const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
const tabs = () => screen.getByRole('group', { name: 'Whose posts' })
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

describe('composer card', () => {
  it('from 640 px has the avatar, the pill and the five shortcuts', async () => {
    setWidth(820)
    open()
    await loaded()
    const card = composerCard()!
    await waitFor(() => expect(card.querySelector('[data-slot="avatar"]')).toHaveClass('size-12'))
    expect(within(card).getByRole('button', { name: 'Share a prompt or a project' })).toHaveClass('h-12', 'rounded-pill')
    expect(within(card).getAllByRole('button').map((b) => b.textContent)).toEqual(['Share a prompt or a project', 'Prompt', 'Repo', 'Video', 'Image', 'Code'])
  })

  it.each([
    ['Share a prompt or a project', '?view=compose'],
    ['Prompt', '?view=compose&type=prompt'],
    ['Repo', '?view=compose&type=link'],
    ['Video', '?view=compose&type=video'],
    ['Image', '?view=compose&type=image'],
    ['Code', '?view=compose&type=code'],
  ])('"%s" opens the composer', async (name, search) => {
    const router = open()
    await loaded()
    await userEvent.click(within(composerCard()!).getByRole('button', { name }))
    expect(router.state.location.search).toBe(search)
  })

  it('is not on phones', async () => {
    setWidth(390)
    open()
    await loaded()
    expect(composerCard()).not.toBeInTheDocument()
  })
})

describe('tabs and filter', () => {
  it('keeps the tab and the filter in the URL, with one "All posts" menu and no chips', async () => {
    const router = open()
    await loaded()
    expect(within(tabs()).getByRole('link', { name: 'Everyone' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('link', { name: 'Prompts' })).toBeNull()
    await userEvent.click(within(tabs()).getByRole('link', { name: 'Friends' }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=friends'))
    const menu = screen.getByRole('button', { name: 'Filter: All posts' })
    expect(menu).toHaveTextContent(/^All posts$/)
    await userEvent.click(menu)
    expect((await screen.findAllByRole('menuitemradio')).map((i) => i.textContent)).toEqual(['All posts', 'Prompts', 'Projects'])
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Prompts' }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=friends&filter=prompts'))
    await waitFor(() => expect(seen.some((s) => s.path.includes('tab=friends&filter=prompts'))).toBe(true))
    expect(screen.getByRole('button', { name: 'Filter: Prompts' })).toHaveTextContent(/^Prompts$/)
  })
})

describe('the feed', () => {
  it('is one post card per post, newest first, 10 a page', async () => {
    open()
    await loaded()
    await waitFor(() => expect(shown()).toEqual(['p1', 'n1', 'app', 'lib']))
    expect(feedList()).toHaveClass('flex', 'flex-col', 'gap-3', 'max-sm:gap-2', 'max-sm:-mx-2.5')
    // The feed's own read (the side read of "Live this week" is a projects page of 50).
    expect(seen.find((s) => s.path.startsWith(PATHS.feed) && s.path.includes('filter=all'))!.path).toContain('limit=10')
  })

  it('takes the authors from the feed page, with no request per author', async () => {
    open()
    await loaded()
    await settle()
    expect(seen.filter((s) => s.path === PATHS.user.replace(':id', OTHER.id))).toEqual([])
  })

  it.each([
    ['prompts', ['p1']],
    ['projects', ['app', 'lib']],
  ])('filter=%s is the same list, filtered', async (filter, ids) => {
    open(`/?filter=${filter}`)
    await waitFor(() => expect(shown()).toEqual(ids))
  })
})

describe('states', () => {
  it('shows skeleton cards while loading', async () => {
    server.use(http.get(`*${PATHS.feed}`, () => delay('infinite')))
    open()
    const status = await screen.findByRole('status', { name: 'Loading posts' })
    expect(status.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(3)
  })

  it('offers Retry when the feed fails', async () => {
    server.use(http.get(`*${PATHS.feed}`, () => failure(400, 'invalid')))
    setWidth(390)
    open()
    const retry = await screen.findByRole('button', { name: 'Retry' })
    server.use(feedHandler)
    await userEvent.click(retry)
    await loaded()
  })

  it('offline shows the offline state and no cards', async () => {
    open()
    await loaded()
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText("You're offline")).toBeInTheDocument()
    expect(cards()).toEqual([])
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

describe('Pit on the empty and problem states (MASCOT.md §3)', () => {
  const pits = () => pitsOnPage().map((el) => el.getAttribute('data-expression'))

  it('shows no Pit while loading, nor once the feed has posts', async () => {
    server.use(http.get(`*${PATHS.feed}`, () => delay('infinite')))
    open()
    await screen.findByRole('status', { name: 'Loading posts' })
    expect(pits()).toEqual([])
  })

  it('shows no Pit above a feed with content', async () => {
    open()
    await loaded()
    expect(pits()).toEqual([])
  })

  it('a feed that fails shows the error Pit with Retry', async () => {
    server.use(http.get(`*${PATHS.feed}`, () => failure(400, 'invalid')))
    open()
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(pits()).toEqual(['error'])
  })

  it('a feed that is offline shows the offline Pit, its hint and Retry', async () => {
    open()
    await loaded()
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText(en.states.offlineHint)).toBeInTheDocument()
    expect(pits()).toEqual(['offline'])
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('a Friends tab with no friends shows Pit waving, the hint and Find people as the action', async () => {
    posts = []
    friends = []
    open('/?tab=friends')
    expect(await screen.findByText(en.feed.empty.noFriendsHint)).toBeInTheDocument()
    expect(pits()).toEqual(['wave'])
    expect(screen.getByRole('link', { name: 'Find people' })).toHaveAttribute('href', '/people')
  })

  it('a Friends tab with no friends but posts of your own is a plain line over them, with no Pit', async () => {
    posts = [note('mine', 1, { authorId: ME.id })]
    friends = []
    open('/?tab=friends')
    expect(await screen.findByText(en.feed.empty.noFriends)).toBeInTheDocument()
    await loaded()
    expect(pits()).toEqual([])
    expect(screen.getByRole('link', { name: 'Find people' })).toHaveAttribute('href', '/people')
  })

  it('a Friends tab with friends but no posts shows Pit waving and no action', async () => {
    posts = []
    open('/?tab=friends')
    expect(await screen.findByText(en.feed.empty.friends)).toBeInTheDocument()
    expect(pits()).toEqual(['wave'])
    expect(screen.queryByRole('link', { name: 'Find people' })).toBeNull()
  })

  it('a filter with nothing shows Pit waving and Clear filter', async () => {
    posts = [note('n1', 1)]
    open('/?filter=prompts')
    expect(await screen.findByRole('link', { name: 'Clear filter' })).toBeInTheDocument()
    expect(pits()).toEqual(['wave'])
  })

  it('an empty Everyone tab (nothing to filter) keeps its plain line, with no Pit', async () => {
    posts = []
    open()
    expect(await screen.findByText(en.feed.empty.all)).toBeInTheDocument()
    expect(pits()).toEqual([])
  })
})

describe('the new-member card (MASCOT.md §4)', () => {
  const card = () => screen.queryByRole('region', { name: en.feed.start.title })
  const noPosts = () => {
    counts = { prompts: 0, projects: 0, posts: 0 }
  }
  const pits = () => pitsOnPage().map((el) => el.getAttribute('data-expression'))

  it('is the first card of the side column, above Live this week, from 1120 px', async () => {
    noPosts()
    open()
    const start = await screen.findByRole('region', { name: en.feed.start.title })
    const side = screen.getByRole('complementary', { name: en.feed.side.label })
    expect(side).toContainElement(start)
    expect(start.parentElement).toBe(side)
    expect(side.firstElementChild).toBe(start)
    await loaded()
    expect(before(start, within(side).getByRole('region', { name: /Live this week/ }))).toBe(true)
    expect(within(start).getByRole('heading', { level: 2, name: en.feed.start.title })).toBeInTheDocument()
    expect(within(start).getByText(en.feed.start.body)).toBeInTheDocument()
    const art = start.querySelector('svg[data-expression]')!
    expect(art).toHaveAttribute('data-expression', 'wave-card')
    expect(art).toHaveAttribute('width', '132')
    expect(art.querySelector('[data-pit="extras"]')).toBeNull()
    expect(within(start).getByRole('button', { name: en.feed.start.action })).toHaveClass('w-full')
  })

  it('is held back while the feed loads, so it does not jump when an empty state arrives', async () => {
    noPosts()
    server.use(http.get(`*${PATHS.feed}`, () => delay('infinite')))
    open()
    await screen.findByRole('status', { name: 'Loading posts' })
    await settle()
    expect(card()).toBeNull()
  })

  it('is hidden until the counts are known', async () => {
    server.use(http.get(`*${PATHS.userPostCounts}`, () => delay('infinite')))
    open()
    await loaded()
    expect(card()).toBeNull()
  })

  it.each([
    [{ prompts: 1, projects: 0, posts: 1 }],
    [{ prompts: 0, projects: 1, posts: 1 }],
    [{ prompts: 0, projects: 0, posts: 1 }], // only a text, link or video post
  ])('is hidden with posts %j', async (value) => {
    counts = value
    open()
    await loaded()
    await settle()
    expect(card()).toBeNull()
    expect(pits()).toEqual([])
  })

  it('goes after the first post without a reload, and nothing is stored', async () => {
    noPosts()
    open()
    await screen.findByRole('region', { name: en.feed.start.title })
    expect(within(card()!).getAllByRole('button')).toHaveLength(1) // no dismiss, only Share a prompt
    const storedKeys = () => Object.keys(window.localStorage).sort()
    const before = storedKeys()
    counts = { prompts: 1, projects: 0, posts: 1 }
    await act(() => queryClient.invalidateQueries({ queryKey: ['postCounts'] }))
    await waitFor(() => expect(card()).toBeNull())
    // The page itself keeps device entries (the language in 'pp.ui'); the card adds none, so no flag, draft or data.
    expect(storedKeys()).toEqual(before)
  })

  it('opens the composer with the prompt type chosen', async () => {
    noPosts()
    const router = open()
    const start = await screen.findByRole('region', { name: en.feed.start.title })
    await userEvent.click(within(start).getByRole('button', { name: en.feed.start.action }))
    expect(router.state.location.search).toBe('?view=compose&type=prompt')
  })

  it('opens the composer screen on phones, where the composer is not a dialog', async () => {
    noPosts()
    setWidth(390)
    const router = open()
    const start = await screen.findByRole('region', { name: en.feed.start.title })
    await userEvent.click(within(start).getByRole('button', { name: en.feed.start.action }))
    expect(router.state.location.pathname).toBe('/compose')
    expect(router.state.location.search).toBe('?type=prompt')
  })

  it('is in the feed column under the composer card from 640 to 1119 px', async () => {
    noPosts()
    setWidth(820)
    open()
    const start = await screen.findByRole('region', { name: en.feed.start.title })
    await loaded()
    expect(screen.queryByRole('complementary', { name: en.feed.side.label })).toBeNull()
    expect(before(composerCard()!, start)).toBe(true)
    expect(before(start, tabs())).toBe(true)
    expect(before(start, feedList())).toBe(true)
    expect(start.querySelector('svg[data-expression]')).toHaveAttribute('width', '88')
    expect(pits()).toEqual(['wave-card'])
  })

  it('is under the tabs on phones', async () => {
    noPosts()
    setWidth(390)
    open()
    const start = await screen.findByRole('region', { name: en.feed.start.title })
    await loaded()
    expect(composerCard()).toBeNull()
    expect(before(tabs(), start)).toBe(true)
    expect(before(start, feedList())).toBe(true)
    expect(start.querySelector('svg[data-expression]')).toHaveAttribute('width', '88')
  })

  it('is not shown beside the Friends tab empty state, so there is only one Pit', async () => {
    noPosts()
    posts = []
    friends = []
    open('/?tab=friends')
    expect(await screen.findByText(en.feed.empty.noFriendsHint)).toBeInTheDocument()
    expect(pits()).toEqual(['wave'])
    expect(card()).toBeNull()
  })

  it('is not shown beside a filter with nothing in it', async () => {
    noPosts()
    posts = [note('n1', 1)] // someone else's text post: this person still has none
    open('/?filter=prompts')
    expect(await screen.findByRole('link', { name: 'Clear filter' })).toBeInTheDocument()
    expect(pits()).toEqual(['wave'])
    expect(card()).toBeNull()
  })

  it('is not shown beside an offline or failed feed', async () => {
    noPosts()
    server.use(http.get(`*${PATHS.feed}`, () => failure(400, 'invalid')))
    open()
    await screen.findByRole('button', { name: 'Retry' })
    expect(pits()).toEqual(['error'])
    expect(card()).toBeNull()
  })

  it('comes back with its text in Hebrew', async () => {
    noPosts()
    await initI18n('he')
    try {
      open()
      expect(await screen.findByRole('region', { name: he.feed.start.title })).toBeInTheDocument()
    } finally {
      await initI18n('en')
    }
  })
})

describe('new posts and more posts', () => {
  const refresh = () => act(() => queryClient.invalidateQueries({ queryKey: ['feed'] }))
  const pill = () => screen.findByRole('button', { name: /^\d+ new posts?$/ })

  it("holds others' new posts behind a primary pill, shows your own at once, and focuses the list when used", async () => {
    const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    open()
    await loaded()
    expect(screen.queryByRole('button', { name: /new post/ })).toBeNull()
    posts = [note('theirs', 0), note('mine', 0, { authorId: ME.id }), ...posts]
    await refresh()
    const button = await pill()
    expect(button).toHaveTextContent('1 new post')
    expect(button).toHaveClass('bg-brand', 'shadow-card')
    expect(button.querySelector('svg')).toHaveClass('lucide-arrow-up')
    await waitFor(() => expect(shown()).toContain('mine'))
    expect(shown()).not.toContain('theirs')
    await userEvent.click(button)
    await waitFor(() => expect(shown()).toContain('theirs'))
    expect(scrolled).toHaveBeenCalledWith({ top: 0 })
    expect(feedList()).toHaveFocus()
    expect(screen.queryByRole('button', { name: /new post/ })).toBeNull()
  })

  it('compares times, not text: a post half a second newer is new', async () => {
    const at = (time: string) => new Date().toISOString().slice(0, 11) + time
    posts = [note('shown', 0, { createdAt: at('00:00:00Z') })]
    open()
    await loaded()
    posts = [note('later', 0, { createdAt: at('00:00:00.500Z') }), ...posts]
    server.use(http.get(`*${PATHS.feed}`, () => data(page(posts) as never)))
    await refresh()
    expect(await pill()).toHaveTextContent('1 new post')
  })

  it('holds new posts behind the pill when the first page was empty', async () => {
    posts = []
    open()
    await screen.findByText(en.feed.empty.all)
    posts = [note('first', 0)]
    await refresh()
    expect(await pill()).toHaveTextContent('1 new post')
    expect(cards()).toEqual([])
  })

  const newer = note('newer', 1) // one object: a poll must find the same time again
  const pages = (older: () => Response) =>
    http.get(`*${PATHS.feed}`, ({ request }) => {
      const query = new URL(request.url).searchParams
      if (query.get('filter') !== 'all') return data(page([]) as never)
      if (query.has('before')) return older()
      return data(page([newer], { hasMore: true, nextCursor: 'c1', authors: { [OTHER.id]: OTHER } }) as never)
    })
  const nextPageReads = () => seen.filter((s) => s.path.includes('filter=all') && s.path.includes('before=')).length

  it('loads the next page when the end of the list comes near', async () => {
    sentinelsInView()
    server.use(pages(() => data(page([note('older', 9)], { authors: { [OTHER.id]: OTHER } }) as never)))
    open()
    await waitFor(() => expect(shown()).toEqual(['newer', 'older']))
  })

  it('a failed next page offers Retry and is not asked for again by itself', async () => {
    sentinelsInView()
    server.use(pages(() => failure(400, 'invalid')))
    open()
    const retry = await screen.findByRole('button', { name: 'Retry' })
    // A poll of the first page must not clear the failure and so ask again.
    await act(() => queryClient.refetchQueries({ queryKey: ['feedHead', 'everyone', 'all'] }))
    await settle()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    // The list has content: the failed page is a plain Retry, not Pit (MASCOT.md §1).
    expect(pitsOnPage()).toEqual([])
    expect(nextPageReads()).toBe(1)
    expect(shown()).toEqual(['newer'])

    server.use(pages(() => data(page([note('older', 9)], { authors: { [OTHER.id]: OTHER } }) as never)))
    await userEvent.click(retry)
    await waitFor(() => expect(shown()).toEqual(['newer', 'older']))
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(nextPageReads()).toBe(2)
  })
})

describe('the Live this week row', () => {
  beforeEach(() => {
    posts = [
      project('a', 1, 'https://a.example'),
      project('a2', 2, 'https://a.example', 'a'), // the same repo: one app
      project('b', 3, 'https://b.example'),
      project('old', 8 * 24, 'https://old.example'),
      project('lib', 4),
    ]
  })

  it('on phones follows the tabs and opens the projects filter', async () => {
    setWidth(390)
    open('/?tab=friends')
    const row = await screen.findByRole('link', { name: '2 apps went live this week' })
    expect(row).toHaveAttribute('href', '/?filter=projects')
    expect(row).toHaveClass('h-14')
    expect(before(tabs(), row)).toBe(true)
  })

  it('from 640 to 1119 px sits under the composer card, above the tabs', async () => {
    setWidth(820)
    open()
    const row = await screen.findByRole('link', { name: '2 apps went live this week' })
    expect(before(composerCard()!, row)).toBe(true)
    expect(before(row, tabs())).toBe(true)
  })

  it('is not shown with the side columns', async () => {
    open()
    await loaded()
    await settle()
    expect(liveRow()).toBeNull()
  })

  it('is hidden when nothing went live this week', async () => {
    setWidth(390)
    posts = [note('n1', 1), project('lib', 2), project('old', 8 * 24, 'https://old.example')]
    open()
    await loaded()
    await settle()
    expect(liveRow()).toBeNull()
  })

  const projectPages = (firstAgeHours: number) =>
    http.get(`*${PATHS.feed}`, ({ request }) => {
      const query = new URL(request.url).searchParams
      if (query.get('filter') !== 'projects') return data(page([note('n1', 1)]) as never)
      if (query.has('before')) return data(page([project('app', firstAgeHours + 1, 'https://app.example')]) as never)
      return data(page([project('lib', firstAgeHours)], { hasMore: true, nextCursor: 'c1' }) as never)
    })
  const olderProjects = () => seen.filter((s) => s.path.includes('filter=projects') && s.path.includes('before=')).length

  it('reads further pages of projects while they are still inside the 7 days', async () => {
    setWidth(390)
    server.use(projectPages(2))
    open()
    expect(await screen.findByRole('link', { name: '1 app went live this week' })).toBeInTheDocument()
    expect(olderProjects()).toBe(1)
  })

  it('stops once the projects are older than 7 days', async () => {
    setWidth(390)
    server.use(projectPages(8 * 24))
    open()
    await loaded()
    await settle()
    expect(olderProjects()).toBe(0)
  })
})

describe('side columns (from 1120 px)', () => {
  const summary = () => screen.findByRole('complementary', { name: 'Your profile' })
  const side = () => screen.queryByRole('complementary', { name: 'Cohort highlights' })

  it('are not there below 1120 px, and ask for nothing', async () => {
    setWidth(820)
    open()
    await loaded()
    await settle()
    expect(screen.queryByRole('complementary')).toBeNull()
    // The suggestions are the side column's alone. The post counts are also read for the new-member card (MASCOT.md §4), once.
    expect(seen.filter((s) => /suggestions/.test(s.path))).toEqual([])
    expect(seen.filter((s) => /post-counts/.test(s.path))).toHaveLength(1)
  })

  it('the profile summary has the name, handle, bio and counts that open the profile', async () => {
    server.use(http.get(`*${PATHS.me}`, () => data({ user: { ...ME, bio: 'Building a recipe scaler.' }, email: 'm@x.test', onboarded: true } as never)))
    friends = [OTHER, person('u3', 'Chen Wei'), person('u4', 'Ben Carter')]
    open()
    const aside = await summary()
    expect(aside.closest('[data-slot="profile-summary-column"]')).not.toBeNull()
    expect(within(aside).getByRole('link', { name: 'Maya' })).toHaveAttribute('href', '/u/maya')
    expect(within(aside).getByText('@maya')).toHaveAttribute('dir', 'ltr')
    expect(within(aside).getByText('Building a recipe scaler.')).toHaveAttribute('dir', 'ltr')
    expect(aside.querySelector('[data-slot="avatar"]')).toHaveClass('size-16')
    expect(await within(aside).findByRole('link', { name: 'Prompts 5' })).toHaveAttribute('href', '/u/maya?tab=posts#posts')
    expect(within(aside).getByRole('link', { name: 'Projects 2' })).toHaveAttribute('href', '/u/maya?tab=posts#projects')
    expect(await within(aside).findByRole('link', { name: 'Friends 3' })).toHaveAttribute('href', '/u/maya?tab=friends')
  })

  it('shows a count of 0 too: every row always has its number', async () => {
    counts = { prompts: 0, projects: 0, posts: 0 }
    friends = []
    open()
    const aside = await summary()
    for (const name of ['Prompts 0', 'Projects 0', 'Friends 0']) {
      expect(await within(aside).findByRole('link', { name })).toBeInTheDocument()
    }
  })

  it('has no number before the counts have arrived', async () => {
    server.use(
      http.get(`*${PATHS.userPostCounts}`, () => delay('infinite')),
      http.get(`*${PATHS.userFriends}`, () => delay('infinite')),
    )
    open()
    const aside = await summary()
    for (const name of ['Prompts', 'Projects', 'Friends']) {
      expect(within(aside).getByRole('link', { name })).toBeInTheDocument()
    }
  })

  it('Live this week has up to 3 rows, one per repo, that open the live app', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    server.use(http.get(`*${PATHS.user}`, () => data({ ...OTHER, displayName: 'Omar Haddad' } as never)))
    server.use(
      http.get(`*${PATHS.feed}`, () =>
        data(
          page(
            [
              project('a', 1, 'https://a.example'),
              project('a2', 2, 'https://a.example', 'a'),
              project('b', 3, 'https://b.example'),
              project('c', 4, 'https://c.example'),
              project('d', 5, 'https://d.example'),
            ],
            { authors: { [OTHER.id]: { ...OTHER, displayName: 'Omar Haddad' } } },
          ) as never,
        ),
      ),
    )
    open()
    const live = await screen.findByRole('region', { name: 'Live this week' })
    expect(live.closest('[data-slot="side-column"]')).not.toBeNull()
    await waitFor(() => expect(within(live).getAllByRole('button')).toHaveLength(3))
    const rows = within(live).getAllByRole('button')
    expect(rows.map((row) => row.querySelector('[dir="ltr"]')!.textContent)).toEqual(['a', 'b', 'c'])
    await waitFor(() => expect(rows[0]!.textContent!.replace(/[⁨⁩]/g, '')).toContain('by Omar'))
    expect(rows[0]).not.toHaveTextContent('Haddad')
    await userEvent.click(rows[1]!)
    expect(opened).toHaveBeenCalledWith('https://b.example', '_blank', 'noopener,noreferrer')
    expect(within(live).getByRole('link', { name: 'All projects' })).toHaveAttribute('href', '/?filter=projects')
  })

  it('has no side column at all when nothing is live and there is nobody to suggest', async () => {
    posts = [note('n1', 1)]
    open()
    await loaded()
    await settle()
    expect(side()).toBeNull()
  })

  const three = () => [person('u3', 'Maya Rosen'), person('u4', 'אלי מזרחי'), person('u5', 'Chen Wei')]

  it('People in your cohort suggests 3 people with Add friend, and See everyone', async () => {
    posts = [note('n1', 1)]
    suggestions = three()
    open()
    const cohort = await screen.findByRole('region', { name: 'People in your cohort' })
    expect(seen.some((s) => s.path.endsWith('/friends/suggestions?limit=3'))).toBe(true)
    expect(screen.queryByRole('region', { name: 'Live this week' })).toBeNull()
    expect(within(cohort).getByRole('link', { name: 'Chen Wei' })).toHaveAttribute('href', '/u/u5')
    expect(within(cohort).getByText('@u5')).toHaveAttribute('dir', 'ltr')
    expect(within(cohort).getByRole('link', { name: 'אלי מזרחי' })).toHaveAttribute('dir', 'rtl')
    const add = within(cohort).getByRole('button', { name: addChen })
    expect(add).toHaveTextContent(/^Add friend$/)
    expect(add).toHaveClass('border-line-strong', 'hit-area', 'h-8')
    expect(within(cohort).getByRole('link', { name: 'See everyone' })).toHaveAttribute('href', '/people')
  })

  it('Add friend sends one request on a double tap, and the person leaves the list', async () => {
    const success = vi.spyOn(toast, 'success').mockReturnValue('id')
    suggestions = three()
    server.use(
      http.post(`*${PATHS.friendRequests}`, async () => {
        await delay(20)
        suggestions = suggestions.filter((s) => s.id !== 'u5')
        return data({ id: 'r1', fromId: ME.id, toId: 'u5', status: 'pending', createdAt: hoursAgo(0) })
      }),
    )
    open()
    const cohort = await screen.findByRole('region', { name: 'People in your cohort' })
    await userEvent.dblClick(within(cohort).getByRole('button', { name: addChen }))
    await waitFor(() => expect(within(cohort).queryByRole('link', { name: 'Chen Wei' })).toBeNull())
    const sends = seen.filter((s) => s.method === 'POST' && s.path === PATHS.friendRequests)
    expect(sends.map((s) => s.body)).toEqual([{ toId: 'u5' }])
    expect(success).toHaveBeenCalledExactlyOnceWith('Request sent')
    expect(within(cohort).getByRole('heading', { name: 'People in your cohort' })).toHaveFocus()
  })

  it.each([
    ['the whole column', [note('n1', 1)]],
    ['only its card', [project('a', 1, 'https://a.example')]],
  ])('when the last suggestion takes %s with it, focus goes to the feed', async (_what, feed) => {
    vi.spyOn(toast, 'success').mockReturnValue('id')
    posts = feed
    suggestions = [person('u5', 'Chen Wei')]
    server.use(
      http.post(`*${PATHS.friendRequests}`, () => {
        suggestions = []
        return data({ id: 'r1', fromId: ME.id, toId: 'u5', status: 'pending', createdAt: hoursAgo(0) })
      }),
    )
    open()
    await userEvent.click(await screen.findByRole('button', { name: addChen }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'People in your cohort' })).toBeNull())
    expect(screen.getByRole('main')).toHaveFocus()
  })

  it('a failed Add friend says so and can be tried again', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue('id')
    suggestions = three()
    server.use(http.post(`*${PATHS.friendRequests}`, () => failure(429, 'rate_limited')))
    open()
    const add = await screen.findByRole('button', { name: addChen })
    await userEvent.click(add)
    await waitFor(() => expect(error).toHaveBeenCalledExactlyOnceWith(en.common.actionFailed))
    expect(add).toBeEnabled()
  })
})

describe('Hebrew', () => {
  afterAll(() => initI18n('en'))

  it('words the screen in Hebrew and keeps the prompt LTR', async () => {
    await initI18n('he')
    open()
    await loaded()
    expect(screen.getByRole('link', { name: 'כולם' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'סינון: כל הפוסטים' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'שיתוף פרומפט או פרויקט' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'עלו לאוויר השבוע' })).toBeInTheDocument()
    expect(screen.getByText('prompt of p1')).toHaveAttribute('dir', 'ltr')
  })

  it('counts two new posts and two live apps with the dual form', async () => {
    await initI18n('he')
    setWidth(390)
    posts = [project('a', 1, 'https://a.example'), project('b', 2, 'https://b.example')]
    open()
    await loaded()
    expect(await screen.findByRole('link', { name: 'שתי אפליקציות עלו לאוויר השבוע' })).toBeInTheDocument()
    posts = [note('x', 0), note('y', 0), ...posts]
    await act(() => queryClient.invalidateQueries({ queryKey: ['feed'] }))
    expect(await screen.findByRole('button', { name: 'שני פוסטים חדשים' })).toBeInTheDocument()
  })
})
