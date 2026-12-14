import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTES } from '@shared/chat-api.ts'
import { DATA_ROUTES } from '@shared/data-api.ts'
import { createHttpDataLayer, DataProvider, type PostCounts } from '@/data'
import { data, failure, githubHandlers, ME, OTHER, page, PATHS, post, presenceDefaults, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { Post, User } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { isolate } from '@/lib/bidi'
import { ProfilePage } from './ProfilePage'

const OMAR: User = { ...OTHER, displayName: 'Omar Haddad', bio: 'Postgres first.', githubUsername: 'omarh', website: 'https://omar.example/blog/' }
const repo = (name: string, liveUrl?: string) => ({ owner: 'o', name, url: `https://github.com/o/${name}`, ...(liveUrl ? { liveUrl } : {}) })
const project = (id: string, name = id, liveUrl?: string) =>
  post(id, { type: 'link', url: `https://github.com/o/${name}`, repo: repo(name, liveUrl), authorId: 'u2' } as Partial<Post>)

let people: User[]
let posts: Post[]
let projects: Post[]
let friends: User[]
let counts: PostCounts
let seen: Seen[]
let scrolled: Element[]

const handlers = () => [
  ...sessionHandlers(),
  ...presenceDefaults(),
  ...githubHandlers({ 'o/app': 'https://app.example' }),
  http.get(`*${PATHS.userByHandle}`, ({ params }) => {
    const found = people.find((p) => p.handle === params.handle)
    return found ? data(found as never) : failure(404, 'not_found')
  }),
  http.get(`*${PATHS.userPosts}`, ({ request }) => {
    const onlyProjects = new URL(request.url).searchParams.get('filter') === 'projects'
    const items = onlyProjects ? projects : posts
    return data(page(items, { authors: { [ME.id]: ME, [OMAR.id]: OMAR } }) as never)
  }),
  http.get(`*${PATHS.userPostCounts}`, () => data(counts)),
  http.get(`*${PATHS.userFriends}`, () => data(friends as never)),
  http.get(`*${PATHS.friendState}`, () => data({ state: 'none' })),
  http.get(`*${PATHS.user}`, ({ params }) => data((params.id === 'me' ? ME : OMAR) as never)),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  people = [ME, OMAR]
  posts = [post('n1', { authorId: 'u2', caption: 'First note' }), project('p-app', 'app', 'https://app.example')]
  projects = [project('p-app', 'app', 'https://app.example'), project('p-lib', 'lib')]
  friends = [ME]
  counts = { prompts: 4, projects: 2, posts: 6 }
  scrolled = []
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this)
  }
  server.use(...handlers())
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

function open(path = '/u/omar') {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      { path: '/u/:handle', element: <ProfilePage /> },
      { path: '/people', element: <p>people screen</p> },
      { path: '/settings', element: <p>settings screen</p> },
      { path: '/messages/*', element: <p>messages screen</p> },
    ],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <RouterProvider router={router} />
      </DataProvider>
    </QueryClientProvider>,
  )
  return router
}

const header = (name = 'Omar Haddad') => screen.findByRole('region', { name })
const cards = () => [...document.querySelectorAll<HTMLElement>('[data-slot="post-card"]')]
const loadedPosts = () => waitFor(() => expect(cards().length).toBeGreaterThan(0))
const tabs = () => screen.getByRole('navigation', { name: en.profile.tabsLabel })
const projectsCard = () => screen.queryByRole('region', { name: en.profile.projects })

describe('profile states', () => {
  it('shows a skeleton while the person loads, under the one h1', async () => {
    server.use(http.get(`*${PATHS.userByHandle}`, () => delay('infinite')))
    open()
    expect(await screen.findByRole('status', { name: en.profile.loading })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: en.profile.title })).toBeInTheDocument()
  })

  it('an unknown handle says so, with a link to People', async () => {
    open('/u/nobody')
    expect(await screen.findByText(en.profile.notFound)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.profile.findPeople })).toHaveAttribute('href', '/people')
    expect(screen.getByRole('link', { name: en.notFound.backToFeed })).toHaveAttribute('href', '/')
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="lost"]')).not.toBeNull()
    expect(seen.filter((s) => /\/posts|post-counts/.test(s.path))).toEqual([])
  })

  it('offers Retry after a failure', async () => {
    server.use(http.get(`*${PATHS.userByHandle}`, () => failure(500, 'server')))
    open()
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    server.use(...handlers())
    await userEvent.click(retry)
    expect(await header()).toBeInTheDocument()
  })

  it('says it is offline instead of showing what it had', async () => {
    open()
    await header()
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText(en.states.offline)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Omar Haddad' })).toBeNull()
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="offline"]')).not.toBeNull()
  })
})

describe('header card', () => {
  it('has the band, the 112 px GitHub avatar, name, handle, bio, GitHub and website', async () => {
    open()
    const card = await header()
    expect(card.querySelector('[data-slot="profile-band"]')).toHaveClass('h-28', 'bg-brand-soft')
    const avatar = card.querySelector('[data-slot="avatar"]')!
    expect(avatar).toHaveClass('size-28')
    expect(avatar.querySelector('img')).toHaveAttribute('src', 'https://github.com/omarh.png?size=192')
    expect(within(card).getByRole('heading', { level: 2, name: 'Omar Haddad' })).toHaveClass('text-title')
    expect(within(card).getByText('@omar')).toHaveAttribute('dir', 'ltr')
    expect(within(card).getByText('Postgres first.')).toHaveAttribute('dir', 'ltr')
    expect(within(card).getByRole('link', { name: 'GitHub: omarh' })).toHaveAttribute('href', 'https://github.com/omarh')
    const site = within(card).getByRole('link', { name: 'Website: omar.example/blog' })
    expect(site).toHaveAttribute('href', 'https://omar.example/blog/')
    expect(site).toHaveAttribute('rel', 'noopener noreferrer')
    expect(within(card).queryByText(en.profile.admin)).toBeNull()
  })

  it('falls back to initials when the GitHub avatar fails to load', async () => {
    open()
    const card = await header()
    fireEvent.error(card.querySelector('[data-slot="avatar"] img')!)
    expect(card.querySelector('[data-slot="avatar"] img')).toBeNull()
    expect(card.querySelector('[data-slot="avatar"]')).toHaveTextContent('OH')
  })

  it('a Hebrew bio reads right to left, and an admin has the label; no links without a GitHub name or website', async () => {
    people = [{ ...OTHER, displayName: 'Omar Haddad', role: 'admin', bio: 'מפתח פול סטאק' }]
    open()
    const card = await header()
    expect(within(card).getByText('מפתח פול סטאק')).toHaveAttribute('dir', 'rtl')
    expect(within(card).getByText(en.profile.admin)).toBeInTheDocument()
    expect(card.querySelector('a[target="_blank"]')).toBeNull()
  })

  it('never links a website that is not http', async () => {
    people = [{ ...OMAR, website: 'javascript:alert(1)' }]
    open()
    const card = await header()
    expect(card.querySelector('a[href^="javascript"]')).toBeNull()
  })

  it('counts prompts, projects and friends as links to their part of the profile', async () => {
    open()
    const card = await header()
    expect(await within(card).findByRole('link', { name: '4 prompts' })).toHaveAttribute('href', '/u/omar?tab=posts#posts')
    expect(within(card).getByRole('link', { name: '2 projects' })).toHaveAttribute('href', '/u/omar?tab=posts#projects')
    expect(await within(card).findByRole('link', { name: '1 friend' })).toHaveAttribute('href', '/u/omar?tab=friends')
  })

  it('hides a count of 0', async () => {
    counts = { prompts: 0, projects: 1, posts: 1 }
    friends = []
    open()
    const card = await header()
    expect(await within(card).findByRole('link', { name: '1 project' })).toBeInTheDocument()
    expect(within(card).queryByRole('link', { name: /prompt|friend/ })).toBeNull()
  })

  it("another person's profile has the friend button and no Edit profile or Settings", async () => {
    open()
    const card = await header()
    expect(await within(card).findByRole('button', { name: en.friend.add })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: en.profile.edit })).toBeNull()
    expect(screen.queryByRole('link', { name: en.settings.title })).toBeNull()
  })

  it("a blocked person's profile says so in place of Add friend (SPEC §6.12), and keeps Unfriend for a friend", async () => {
    server.use(http.get(`*${PATHS.userByHandle}`, () => data({ ...OMAR, blocked: true } as never)))
    open()
    const card = await header()
    expect(await within(card).findByText(en.friend.blocked)).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: en.friend.add })).toBeNull()
  })

  it("a blocked friend's profile still has the Friends menu to unfriend", async () => {
    server.use(
      http.get(`*${PATHS.userByHandle}`, () => data({ ...OMAR, blocked: true } as never)),
      http.get(`*${PATHS.friendState}`, () => data({ state: 'friends' })),
    )
    open()
    const card = await header()
    expect(await within(card).findByRole('button', { name: new RegExp(en.friend.friends) })).toBeInTheDocument()
    expect(within(card).queryByText(en.friend.blocked)).toBeNull()
    // Nobody starts a chat with a blocked account, friend or not.
    expect(within(card).queryByRole('button', { name: /^Message/ })).toBeNull()
  })

  it("a friend's profile has the neutral Message button, which opens the unsent thread; a non-friend's has none", async () => {
    server.use(
      http.get(`*${PATHS.friendState}`, () => data({ state: 'friends' })),
      http.get(`*${new URL(CHAT_ROUTES.direct('u2'), 'http://x').pathname}`, () => data(null)),
    )
    const router = open()
    const card = await header()
    const message = await within(card).findByRole('button', { name: `Message ${isolate('Omar Haddad')}` })
    expect(message).not.toHaveClass('bg-brand')
    await userEvent.click(message)
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/to/omar'))
  })

  it('has no Message button for a person who is not a friend, or for yourself', async () => {
    open()
    const card = await header()
    await within(card).findByRole('button', { name: en.friend.add })
    expect(within(card).queryByRole('button', { name: /^Message/ })).toBeNull()
  })

  it.each(['/u/me', '/u/maya'])('%s, your own, has Edit profile and Settings and no friend button', async (path) => {
    open(path)
    const card = await header('Maya')
    const edit = within(card).getByRole('link', { name: en.profile.edit })
    expect(edit).toHaveAttribute('href', '/settings#profile')
    expect(edit).toHaveClass('border-line-strong')
    expect(edit).not.toHaveClass('bg-brand')
    expect(within(card).getByRole('link', { name: en.settings.title })).toHaveAttribute('href', '/settings')
    await loadedPosts()
    expect(seen.filter((s) => /by-handle|friends\/state/.test(s.path))).toEqual([])
  })
})

describe('tabs', () => {
  it('Posts is the current tab; Friends is in the URL and shows the grid', async () => {
    friends = [ME, { ...OTHER, id: 'u3', handle: 'chen', displayName: 'Chen Wei', bio: 'Systems nerd.' }]
    const router = open()
    await header()
    expect(within(tabs()).getByRole('link', { name: en.profile.tab.posts })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(within(tabs()).getByRole('link', { name: en.profile.tab.friends }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=friends'))
    expect(within(tabs()).getByRole('link', { name: en.profile.tab.friends })).toHaveAttribute('aria-current', 'page')
    const grid = await screen.findByRole('list', { name: en.profile.tab.friends })
    expect(grid).toHaveClass('sm:grid-cols-2')
    expect(within(grid).getAllByRole('listitem')).toHaveLength(2)
    expect(within(grid).getByRole('link', { name: 'Chen Wei' })).toHaveAttribute('href', '/u/chen')
    expect(within(grid).getByText('@chen')).toHaveAttribute('dir', 'ltr')
    expect(within(grid).getByText('Systems nerd.')).toHaveClass('truncate')
    // Each friend who is not you has the friend button, above the card's own link.
    const chen = within(grid).getAllByRole('listitem')[1]!
    const add = await within(chen).findByRole('button', { name: en.friend.add })
    expect(add.closest('[data-slot="person-action"]')).toHaveClass('relative', 'z-10')
    expect(cards()).toHaveLength(0)
    expect(projectsCard()).toBeNull()
  })

  it('an empty friends tab says so; your own one links to People', async () => {
    friends = []
    open('/u/me?tab=friends')
    expect(await screen.findByText(en.profile.noFriends)).toBeInTheDocument()
    // Inside the tab panel: 120 px, and the only Pit.
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="wave"]')).toHaveAttribute('width', '120')
    expect(screen.getByRole('link', { name: en.profile.findPeople })).toHaveAttribute('href', '/people')
  })

  it('a failed friends list offers Retry', async () => {
    server.use(http.get(`*${PATHS.userFriends}`, () => failure(500, 'server')))
    open('/u/omar?tab=friends')
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="error"]')).toHaveAttribute('width', '120')
    server.use(...handlers())
    await userEvent.click(retry)
    expect(await screen.findByRole('list', { name: en.profile.tab.friends })).toBeInTheDocument()
    expect(document.querySelector('svg[data-expression]')).toBeNull()
  })

  it('underlines the current tab only, 2 px', async () => {
    open()
    await header()
    const current = within(tabs()).getByRole('link', { name: en.profile.tab.posts })
    expect(current).toHaveClass('before:h-0.5', 'before:bg-brand-mark')
    expect(within(tabs()).getByRole('link', { name: en.profile.tab.friends })).not.toHaveClass('before:h-0.5')
  })

  it('an unknown tab is Posts', async () => {
    open('/u/omar?tab=nope')
    await loadedPosts()
    expect(within(tabs()).getByRole('link', { name: en.profile.tab.posts })).toHaveAttribute('aria-current', 'page')
  })
})

describe('Posts tab', () => {
  it('starts with the Projects card (96 px bands, two columns from 640 px), then the posts', async () => {
    open()
    await loadedPosts()
    const card = projectsCard()!
    const grid = within(card).getByRole('list')
    expect(grid).toHaveClass('grid-cols-1', 'sm:grid-cols-2')
    // Live cards (M6.5): a repo stored bare shows a skeleton until GitHub answers.
    await waitFor(() => expect(within(card).getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['o/app', 'o/lib']))
    for (const band of card.querySelectorAll('[data-slot="repo-band"]')) expect(band).toHaveClass('h-24')
    // Post cards keep the 112 px band (once GitHub has answered: the live card loads a repo stored bare).
    await waitFor(() => expect(cards()[1]!.querySelector('[data-slot="repo-band"]')).toHaveClass('h-28'))
    expect(card.compareDocumentPosition(cards()[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(seen.some((s) => s.path === DATA_ROUTES.userPosts('u2', { limit: 50, filter: 'projects' }))).toBe(true)
  })

  it('View code on a project opens the code viewer for the newest post about it', async () => {
    const user = userEvent.setup()
    const router = open()
    await loadedPosts()
    const lib = await within(projectsCard()!).findByRole('group', { name: 'o/lib' })
    await user.click(within(lib).getByRole('button', { name: en.repo.viewCode }))
    expect(router.state.location.pathname).toBe('/u/omar')
    expect(router.state.location.search).toBe('?view=code&post=p-lib')
  })

  it('shows a repo posted twice once', async () => {
    projects = [project('new', 'app', 'https://app.example'), project('old', 'app')]
    open()
    await loadedPosts()
    expect(await within(projectsCard()!).findAllByRole('group')).toHaveLength(1)
    // The live site is GitHub's answer for o/app.
    expect(await within(projectsCard()!).findByRole('button', { name: en.repo.openLive })).toBeInTheDocument()
  })

  it('has no Projects card for a person with no projects', async () => {
    projects = []
    open()
    await loadedPosts()
    expect(projectsCard()).toBeNull()
  })

  it('says there are no posts yet', async () => {
    posts = []
    projects = []
    open()
    expect(await screen.findByText(en.profile.noPosts)).toBeInTheDocument()
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="wave"]')).toHaveAttribute('width', '120')
  })

  it('shows skeletons while loading and Retry after a failure', async () => {
    server.use(http.get(`*${PATHS.userPosts}`, () => failure(500, 'server')))
    open()
    await header()
    expect(screen.getByRole('status', { name: en.feed.loading })).toBeInTheDocument()
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    server.use(...handlers())
    await userEvent.click(retry)
    await loadedPosts()
  })

  it('loads the next page when the end comes near', async () => {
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
    try {
      server.use(
        http.get(`*${PATHS.userPosts}`, ({ request }) => {
          const query = new URL(request.url).searchParams
          if (query.get('filter')) return data(page([]) as never)
          const older = query.get('before') !== null
          return data(page([post(older ? 'old' : 'new', { authorId: 'u2' })], older ? {} : { hasMore: true, nextCursor: 'next' }) as never)
        }),
      )
      open()
      await waitFor(() => expect(cards()).toHaveLength(2))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([
    ['projects', 'projects'],
    ['posts', 'posts'],
  ])('arriving on #%s scrolls to that part once it has loaded', async (hash, id) => {
    open(`/u/omar?tab=posts#${hash}`)
    await loadedPosts()
    await waitFor(() => expect(scrolled.map((el) => el.id)).toContain(id))
  })
})

describe('Hebrew', () => {
  it('has the Hebrew labels, with the handle still left to right', async () => {
    await initI18n('he')
    try {
      open()
      const card = await header()
      expect(await within(card).findByRole('link', { name: `4 ${he.profile.count.prompts_other}` })).toBeInTheDocument()
      expect(within(card).getByText('@omar')).toHaveAttribute('dir', 'ltr')
      expect(within(card).getByText('Postgres first.')).toHaveAttribute('dir', 'ltr')
      expect(screen.getByRole('navigation', { name: he.profile.tabsLabel })).toBeInTheDocument()
    } finally {
      await initI18n('en')
    }
  })
})

describe('presence dot on the profile (RC-spec §4)', () => {
  it('shows the green dot on an online friend\'s avatar', async () => {
    server.use(http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online: [OMAR.id] })))
    open()
    const card = await header()
    await waitFor(() => expect(card.querySelectorAll('[data-slot="presence-dot"]')).toHaveLength(1))
  })

  it('shows no dot for a person who is not in the online list', async () => {
    open()
    const card = await header()
    await settle()
    expect(card.querySelectorAll('[data-slot="presence-dot"]')).toHaveLength(0)
  })

  it('never shows a dot on your own profile', async () => {
    people = [ME, OMAR]
    server.use(http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online: [ME.id, OMAR.id] })))
    open('/u/maya')
    const card = await header('Maya')
    await settle()
    expect(card.querySelectorAll('[data-slot="presence-dot"]')).toHaveLength(0)
  })
})
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
