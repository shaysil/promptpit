import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { PATHS, data, page, server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import { CHAT_ROUTES } from '@shared/chat-api.ts'
import { Providers } from './providers'
import { routes } from './router'

// The unread count is a placeholder (0) until the notifications repository exists, so tests set it.
const unread = vi.hoisted(() => ({ count: 0 }))
vi.mock('./layouts/useUnreadAlerts', () => ({ useUnreadAlerts: () => unread.count }))
// The Messages badge reads the number of unread, unmuted conversations from the chat repository; tests set the answer.
const chatUnread = vi.hoisted(() => ({ count: 0, asked: false }))
const chatUnreadHandler = () =>
  http.get(`*${CHAT_ROUTES.unread()}`, () => {
    chatUnread.asked = true
    return data({ count: chatUnread.count })
  })

// Every screen here is behind the route guard, so the server says someone is signed in.
const signedOut = () => http.get(`*${PATHS.session}`, () => HttpResponse.json(null))
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
// The home screen behind `/` reads the feed; here it is empty.
const emptyFeed = () => http.get(`*${PATHS.feed}`, () => data(page([]) as never))
// Its side columns read counts, friends and suggestions; here there are none.
const emptyColumns = () => [
  http.get(`*${PATHS.userFriends}`, () => data([])),
  http.get(`*${PATHS.userPostCounts}`, () => data({ prompts: 0, projects: 0, posts: 0 })),
  http.get(`*${PATHS.friendSuggestions}`, () => data([])),
]
// People reads the directory and the requests waiting; here both are empty.
const emptyPeople = () => [http.get(`*${PATHS.users}`, () => data([])), http.get(`*${PATHS.incoming}`, () => data([]))]
// The sign-in and create-account pages read which social providers are set up; here none is, so the page does not
// wait on (or retry) a request nothing answers.
const noProviders = () => http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: [] }))
// The Messages list reads the conversations and who is online; here there are none.
const emptyMessages = () => [
  http.get(`*${CHAT_ROUTES.conversations()}`, () => data({ items: [] })),
  http.get(`*${CHAT_ROUTES.presence()}`, () => data({ online: [] })),
]
beforeEach(() => server.use(chatUnreadHandler(), ...emptyMessages(), ...sessionHandlers(), noProviders(), emptyFeed(), ...emptyColumns(), ...emptyPeople()))
afterEach(() => server.resetHandlers())

beforeAll(async () => {
  await initI18n('en')
  // Warm every lazy chunk (and the compose dialog) once, so no test pays the cold transform
  // inside the default 5 s timeout.
  await Promise.all([
    import('@/features/auth-ui/WelcomePage'),
    import('@/features/auth-ui/CreateAccountPage'),
    import('@/features/auth-ui/OnboardingPage'),
    import('@/features/post-detail/PostDetailPage'),
    import('@/features/composer/ComposerPage'),
    import('@/features/composer/ComposerDialog'),
    import('@/features/people/PeoplePage'),
    import('@/features/profile/ProfilePage'),
    import('@/features/alerts/AlertsPage'),
    import('@/features/market/MarketPage'),
    import('@/features/messages/MessagesLayout'),
    import('@/features/messages/NewGroupPage'),
    import('@/features/messages/ConversationInfo'),
    import('@/features/settings/SettingsPage'),
    import('./NotFoundPage'),
  ])
})

const original = window.matchMedia

let viewportWidth = 0
let listeners: { query: string; wasMatching: boolean; fn: () => void }[] = []
const matchesAt = (query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query)
  return min ? viewportWidth >= Number(min[1]) : false
}

/** Makes matchMedia report the given min-width queries as matching, and keeps the `change` listeners for `resizeTo`. */
function setWidth(px: number) {
  viewportWidth = px
  listeners = []
  window.matchMedia = ((query: string) => {
    const mql = {
      get matches() {
        return matchesAt(query)
      },
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: (_type: string, fn: () => void) => {
        listeners.push({ query, wasMatching: matchesAt(query), fn })
      },
      removeEventListener: (_type: string, fn: () => void) => {
        listeners = listeners.filter((l) => l.fn !== fn)
      },
      dispatchEvent: () => false,
    }
    return mql as unknown as MediaQueryList
  }) as typeof window.matchMedia
}

/** Changes the width after the app is rendered and fires `change` on every query that crosses its threshold. */
async function resizeTo(px: number) {
  viewportWidth = px
  await act(async () => {
    for (const l of listeners) {
      const now = matchesAt(l.query)
      if (now !== l.wasMatching) {
        l.wasMatching = now
        l.fn()
      }
    }
  })
}

afterEach(() => {
  window.matchMedia = original
})

/** Renders the app at `path` and waits for the route's lazy chunk, so assertions can be synchronous. */
async function renderUnmountable(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const { unmount } = render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
  await waitFor(() => expect(router.state.initialized).toBe(true))
  await screen.findByRole('main')
  return { router, unmount }
}

async function renderAt(path: string) {
  return (await renderUnmountable(path)).router
}

const PHONE_ORDER = ['Feed', 'People', 'Messages', 'Market', 'Post', 'Alerts', 'Profile'] // the phone's seven tabs

/**
 * The one control of each of the seven items, in order: Profile (last) is a menu button, the rest are links (in the top
 * bar Post is a button too). The Profile avatar's initials are hidden from assistive tech, so not part of the name.
 */
function navControls(nav: HTMLElement, buttons: number[] = [6]) {
  const items = within(nav).getAllByRole('listitem')
  expect(items).toHaveLength(7)
  expect(within(nav).getAllByRole('link')).toHaveLength(7 - buttons.length)
  return items.map((li, i) => within(li).getByRole(buttons.includes(i) ? 'button' : 'link'))
}

function expectNames(controls: HTMLElement[], names: string[]) {
  controls.forEach((control, i) => expect(control).toHaveAccessibleName(names[i]))
}

describe('breakpoints', () => {
  it.each([
    [639, 'phone'],
    [640, 'wide'],
    [1023, 'wide'],
    [1024, 'wide'],
    [1119, 'wide'],
    [1120, 'wide'],
    [1280, 'wide'],
  ])('at %i px there is one navigation and one top bar: the %s shell', async (width, kind) => {
    setWidth(width)
    await renderAt('/')
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const bar = screen.getByRole('banner')
    // The home side columns and the chat dock are landmarks of their own, only from 1120 px (the highlights card is the side column).
    // The profile summary loads on demand, so it is waited for.
    await waitFor(() =>
      expect(screen.queryAllByRole('complementary').map((a) => a.getAttribute('aria-label'))).toEqual(
        width >= 1120 ? ['Your profile', 'Cohort highlights', 'Chats'] : [],
      ),
    )
    expect(within(bar).getByRole('link', { name: 'PromptPit' })).toHaveClass('text-title')
    // Phones: the tab bar below, and the top bar has the logo only. From 640 px the seven items are in the top bar.
    expect(bar.contains(nav)).toBe(kind === 'wide')
    expect(Boolean(within(bar).queryByRole('button', { name: 'Post' }))).toBe(kind === 'wide')
    expect(Boolean(within(bar).queryByRole('button', { name: 'Profile' }))).toBe(kind === 'wide')
    expect(Boolean(within(nav).queryByRole('link', { name: 'Post' }))).toBe(kind === 'phone')
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
  })
})

describe('phone layout (< 640 px)', () => {
  it('shows a logo-only top bar and a tab bar with the seven items in order: Feed, People, Messages, Market, Post, Alerts, Profile', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expectNames(navControls(nav), PHONE_ORDER)
    const bar = screen.getByRole('banner')
    expect(within(bar).getAllByRole('link')).toHaveLength(1)
    expect(within(bar).queryByRole('button')).toBeNull()
    expect(bar.querySelector('[data-slot="avatar"]')).toBeNull()
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
  })

  it('the Post tab (fifth of seven) links to the full-screen /compose; there is no floating New post button', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const links = within(nav).getAllByRole('link')
    expect(links[4]).toHaveAccessibleName('Post')
    expect(links[4]).toHaveAttribute('href', '/compose')
    expect(links[3]).toHaveAccessibleName('Market')
    expect(links[3]).toHaveAttribute('href', '/market')
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull()
  })

  it('has the seven tabs on every main screen, and none on the full-screen composer', async () => {
    setWidth(390)
    for (const path of ['/', '/people', '/alerts', '/messages', '/market', '/u/maya', '/settings', '/p/abc']) {
      const { unmount } = await renderUnmountable(path)
      const nav = screen.getByRole('navigation', { name: 'Main' })
      expect(navControls(nav), path).toHaveLength(7)
      unmount()
    }
    const { unmount } = await renderUnmountable('/compose')
    expect(screen.queryByRole('navigation')).toBeNull()
    unmount()
  })

  it('pads the page so the last row scrolls clear of the tab bar', async () => {
    setWidth(390)
    await renderAt('/people')
    expect(screen.getByRole('main')).toHaveClass('pb-[var(--phone-bottom-clearance)]')
  })

  it('tapping Post goes to /compose and the tab bar is gone', async () => {
    setWidth(390)
    const router = await renderAt('/people')
    await userEvent.click(screen.getByRole('link', { name: 'Post' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/compose'))
    await screen.findByRole('heading', { level: 1, name: 'New post' })
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('the Profile tab shows the user avatar at 28 px in place of an icon', async () => {
    setWidth(390)
    await renderAt('/')
    const profile = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Profile' })
    expect(profile.querySelector('[data-slot="avatar"]')).toHaveClass('size-7')
    expect(profile.querySelector('svg')).toBeNull()
    await userEvent.click(profile)
    expect(await screen.findByRole('menuitem', { name: 'My profile' })).toHaveAttribute('href', '/u/me')
  })

  it('is a 64 px tab bar with a 1 px top line under the page', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveClass('border-t', 'border-line', 'bg-panel', 'shadow-tabbar')
    expect(within(nav).getByRole('list')).toHaveClass('h-[calc(var(--tabbar-h)-1px)]', 'grid-cols-7')
  })

  it('/market is the Market tab: current, with its Store icon', async () => {
    setWidth(390)
    await renderAt('/market')
    const market = screen.getByRole('link', { name: 'Market' })
    expect(market).toHaveAttribute('aria-current', 'page')
    expect(market).toHaveClass('text-nav-on', 'font-semibold')
    expect(market.querySelector('svg')).toHaveClass('lucide-store')
    expect(screen.getByRole('link', { name: 'Messages' })).not.toHaveAttribute('aria-current')
  })

  it('the active tab is violet (--nav-on), the others muted', async () => {
    setWidth(390)
    await renderAt('/people')
    expect(screen.getByRole('link', { name: 'People' })).toHaveClass('text-nav-on', 'font-semibold')
    expect(screen.getByRole('link', { name: 'Feed' })).toHaveClass('text-muted-foreground')
    expect(screen.getByRole('link', { name: 'Feed' })).not.toHaveClass('text-nav-on')
  })

  it('marks the current item and hides the Alerts badge when nothing is unread', async () => {
    setWidth(390)
    await renderAt('/people')
    expect(screen.getByRole('link', { name: 'People' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Feed' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Alerts' })).toHaveTextContent(/^Alerts$/)
  })
})

describe('full-screen compose', () => {
  it('on phones /compose has no top bar and no bottom nav', async () => {
    setWidth(390)
    await renderAt('/compose')
    expect(screen.getByRole('heading', { level: 1, name: 'New post' })).toBeInTheDocument()
    expect(screen.queryByRole('banner')).toBeNull()
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('from 640 px /compose keeps the top bar', async () => {
    setWidth(800)
    await renderAt('/compose')
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })
})

describe('focus on route change (SPEC 10.1)', () => {
  it('moves focus to <main> when navigating from the auth layout into the shell', async () => {
    setWidth(390)
    server.use(signedOut())
    await renderAt('/welcome')
    // <main> is up before the session answers, and the form inside waits for that answer: wait for the form itself.
    const email = await screen.findByLabelText('Email')
    server.use(...sessionHandlers(), http.post(`*${PATHS.signIn}`, () => HttpResponse.json({ user: { id: 'me' } })))
    await userEvent.type(email, 'maya@example.test')
    await userEvent.type(screen.getByLabelText('Password'), 'password-1')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    // Sign-in, session load and the lazy home screen: more than waitFor's 1 s when the machine is busy.
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus(), { timeout: 5000 })
    expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeInTheDocument()
  })

  it('moves focus to <main> after navigating, but not on first render or for search-only changes', async () => {
    setWidth(390)
    const router = await renderAt('/')
    expect(screen.getByRole('main')).not.toHaveFocus()
    await userEvent.click(screen.getByRole('link', { name: 'People' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/people'))
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
    // A search-only change leaves focus alone.
    ;(screen.getByRole('link', { name: 'Alerts' }) as HTMLElement).focus()
    await act(() => router.navigate('/people?tab=x'))
    expect(screen.getByRole('link', { name: 'Alerts' })).toHaveFocus()
  })

  it('does the same in the auth layout', async () => {
    setWidth(390)
    server.use(signedOut())
    const router = await renderAt('/welcome')
    expect(screen.getByRole('main')).not.toHaveFocus()
    await act(() => router.navigate('/welcome/create'))
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  })
})

describe('phone /compose Close', () => {
  it('goes back when the app has history', async () => {
    setWidth(390)
    const router = await renderAt('/people')
    await act(() => router.navigate('/compose'))
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/people'))
  })

  it('goes to the feed when /compose was the entry the tab loaded on', async () => {
    setWidth(390)
    const router = await renderAt('/compose')
    expect(router.state.location.key).toBe('default')
    const close = screen.getByRole('button', { name: 'Close' })
    await userEvent.click(close)
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  it('is a 44 px control', async () => {
    setWidth(390)
    await renderAt('/compose')
    expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('size-11')
  })

  it('is absent where the top bar is', async () => {
    setWidth(800)
    await renderAt('/compose')
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
  })
})

describe.each([640, 800, 1119, 1280])('top bar layout at %i px', (width) => {
  it('has Feed, People, Messages, Post, Alerts and Profile in order at the inline-end, and no New post button', async () => {
    setWidth(width)
    await renderAt('/')
    const bar = screen.getByRole('banner')
    const nav = within(bar).getByRole('navigation', { name: 'Main' })
    // From 1120 px, off the chat pages, Messages is the button that opens the dock's list of chats (RC-spec §3).
    expectNames(navControls(nav, width >= 1120 ? [2, 4, 6] : [4, 6]), ['Feed', 'People', 'Messages', 'Market', 'Post', 'Alerts', 'Profile'])
    // The logo is the first thing in the row, then the nav; the row spreads them to the two ends.
    expect(bar.firstElementChild).toHaveClass('justify-between')
    expect(bar.firstElementChild!.firstElementChild).toBe(within(bar).getByRole('link', { name: 'PromptPit' }))
    const me = within(bar).getByRole('button', { name: 'Profile' })
    expect(me.querySelector('[data-slot="avatar"]')).toHaveClass('size-7')
    expect(me.querySelector('svg')).toBeNull()
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull()
    expect(within(bar).queryByRole('complementary')).toBeNull()
    await userEvent.click(me)
    expect(await screen.findByRole('menuitem', { name: 'My profile' })).toHaveAttribute('href', '/u/me')
  })

  it('marks the active item with --brand-text, 600 and a 2 px --brand-mark bar, and the others muted', async () => {
    setWidth(width)
    await renderAt('/')
    const feed = screen.getByRole('link', { name: 'Feed' })
    expect(feed).toHaveClass('text-brand-text', 'font-semibold')
    expect(feed).toHaveAttribute('aria-current', 'page')
    expect(feed.querySelector('[data-slot="nav-active-bar"]')).toHaveClass('h-0.5', 'bg-brand-mark')
    const people = screen.getByRole('link', { name: 'People' })
    expect(people).toHaveClass('text-muted-foreground')
    expect(people.querySelector('[data-slot="nav-active-bar"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Post' }).querySelector('[data-slot="nav-active-bar"]')).toBeNull()
    expect(screen.getAllByRole('link').flatMap((l) => [...l.querySelectorAll('[data-slot="nav-active-bar"]')])).toHaveLength(1)
    expect(screen.getByRole('banner').parentElement).toHaveClass('bg-page')
  })

  it('opens the compose overlay once from Post, keeping the query, and not again while it is open', async () => {
    setWidth(width)
    const router = await renderAt('/people?tab=x')
    const post = within(screen.getByRole('banner')).getByRole('button', { name: 'Post' })
    await userEvent.click(post)
    expect(await screen.findByRole('dialog', { name: 'New post' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/people')
    expect(router.state.location.search).toBe('?tab=x&view=compose')
    const key = router.state.location.key
    // The dialog is modal, so the user cannot click behind it; a programmatic click must still be a no-op.
    post.click()
    await act(async () => {})
    expect(router.state.location.key).toBe(key)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })
})

describe('top bar layout in Hebrew', () => {
  afterEach(async () => {
    await initI18n('en')
  })

  it('names the seven items in the same order (the bar mirrors through CSS), with logical spacing only', async () => {
    await initI18n('he')
    setWidth(1280)
    await renderAt('/')
    const bar = screen.getByRole('banner')
    const nav = within(bar).getByRole('navigation', { name: 'ראשי' })
    expectNames(navControls(nav, [2, 4, 6]), ['פיד', 'אנשים', 'הודעות', 'שוק', 'פרסום', 'התראות', 'פרופיל'])
    expect(bar.outerHTML).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/)
    expect(bar.outerHTML).not.toMatch(/text-left|text-right/)
  })
})

describe('the unread badge in the top bar at 640 px', () => {
  afterEach(async () => {
    unread.count = 0
    await initI18n('en')
  })

  it.each([
    ['en', 'Alerts, 99 unread alerts'],
    ['he', 'התראות, 99 התראות שלא נקראו'],
  ] as const)('shows 99 on the Alerts item (%s), pinned to the icon corner', async (lang, name) => {
    await initI18n(lang)
    unread.count = 99
    setWidth(640)
    await renderAt('/')
    const bar = screen.getByRole('banner')
    const alerts = within(bar).getByRole('link', { name })
    expect(within(alerts).getByText('99')).toBeVisible()
    expect(within(alerts).getByText('99').parentElement).toHaveClass('bg-brand', 'absolute', '-end-[9px]')
    expect(bar.querySelector('[data-slot="avatar"]')).toBeInTheDocument()
  })
})

describe('the Messages item', () => {
  afterEach(async () => {
    chatUnread.count = 0
    chatUnread.asked = false
    await initI18n('en')
  })

  it('has a plain name, no badge and a link to /messages when no conversation is unread', async () => {
    setWidth(390)
    await renderAt('/people')
    const messages = screen.getByRole('link', { name: 'Messages' })
    expect(messages).toHaveAttribute('href', '/messages')
    expect(messages).toHaveTextContent(/^Messages$/)
    expect(messages.querySelector('[data-slot="badge"]')).toBeNull()
    // Wait until the unread count was asked for and answered, then check again.
    await waitFor(() => expect(chatUnread.asked).toBe(true))
    await act(async () => {})
    expect(messages.querySelector('[data-slot="badge"]')).toBeNull()
    expect(messages).toHaveTextContent(/^Messages$/)
    expect(messages).not.toHaveAttribute('aria-current')
  })

  it.each([
    [390, 'en', 1, 'Messages, 1 unread conversation'],
    [390, 'en', 3, 'Messages, 3 unread conversations'],
    [800, 'en', 3, 'Messages, 3 unread conversations'],
    [390, 'he', 1, 'הודעות, שיחה אחת עם הודעות שלא נקראו'],
    [390, 'he', 2, 'הודעות, שתי שיחות עם הודעות שלא נקראו'],
    [800, 'he', 5, 'הודעות, 5 שיחות עם הודעות שלא נקראו'],
  ] as const)('at %i px (%s) shows %i on the brand fill and names it "%s"', async (width, lang, count, name) => {
    await initI18n(lang)
    chatUnread.count = count
    setWidth(width)
    await renderAt('/')
    const link = await screen.findByRole('link', { name })
    expect(link).toHaveAttribute('href', '/messages')
    const shown = within(link).getByText(String(count))
    expect(shown).toHaveAttribute('aria-hidden', 'true')
    expect(shown.parentElement).toHaveClass('bg-brand')
    // Only Messages carries this badge: Alerts (mocked at 0) has none.
    expect(screen.getAllByRole('link').flatMap((l) => [...l.querySelectorAll('[data-slot="badge"]')])).toHaveLength(1)
  })

  it.each(['/messages', '/messages/c1', '/messages/c1/info'])('is the current item on %s, and only then', async (path) => {
    setWidth(390)
    await renderAt(path)
    expect(screen.getByRole('link', { name: 'Messages' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'People' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Messages' })).toHaveClass('text-nav-on')
  })

  it('keeps the #m-<id> hash of a mention alert on a thread route, with Messages current (RC.8)', async () => {
    setWidth(390)
    const router = await renderAt('/messages/c1#m-01J0000000000000000000000A')
    expect(screen.getByRole('heading', { level: 1, name: 'Messages' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Messages' })).toHaveAttribute('aria-current', 'page')
    expect(router.state.location.pathname).toBe('/messages/c1')
    expect(router.state.location.hash).toBe('#m-01J0000000000000000000000A')
  })

  it('is one of seven equal columns whose controls fill the bar height (the e2e measures the real 44 px targets)', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('list')).toHaveClass('grid-cols-7')
    for (const control of navControls(nav)) expect(control).toHaveClass('h-full')
  })
})

describe('the page columns (NETWORK 2)', () => {
  const columns = () => document.querySelector('[data-slot="columns"]')

  it.each([1120, 1280, 1600])('at %i px home is three columns in at most 1176 px: 232 / up to 560 / 288 with 24 px gaps', async (width) => {
    setWidth(width)
    await renderAt('/')
    const grid = columns()!
    expect(grid).toHaveClass('max-w-[1176px]', 'mx-auto', 'gap-6', 'px-6', 'grid-cols-[232px_minmax(0,560px)_288px]')
    // Profile summary slot, the feed (main) and the side column slot, in that order.
    expect([...grid.children].map((c) => c.getAttribute('data-slot') ?? c.tagName.toLowerCase())).toEqual([
      'profile-summary-column',
      'main',
      'side-column',
    ])
    expect(grid.children[0]).toContainElement(await screen.findByRole('complementary', { name: 'Your profile' }))
    // Nothing is live and there is nobody to suggest, so the side column has nothing in it.
    expect(grid.children[2]).toBeEmptyDOMElement()
    expect(screen.getByRole('main').parentElement).toBe(grid)
  })

  it.each([640, 820, 1119])('at %i px home is one centred column of at most 560 px with no slots', async (width) => {
    setWidth(width)
    await renderAt('/')
    expect(columns()).toBeNull()
    expect(document.querySelector('[data-slot="profile-summary-column"]')).toBeNull()
    expect(document.querySelector('[data-slot="side-column"]')).toBeNull()
    expect(screen.getByRole('main')).toHaveClass('mx-auto', 'max-w-[560px]', 'w-full')
  })

  it('follows the window across 1120 px: the columns appear and disappear without a reload', async () => {
    setWidth(1119)
    await renderAt('/')
    expect(columns()).toBeNull()
    await resizeTo(1120)
    expect(columns()).not.toBeNull()
    expect(screen.getByRole('main').parentElement).toBe(columns())
    await resizeTo(1000)
    expect(columns()).toBeNull()
    expect(screen.getByRole('main')).toHaveClass('max-w-[560px]')
    await resizeTo(390)
    expect(screen.getByRole('main')).not.toHaveClass('max-w-[560px]')
  })

  it('at 390 px the phone layout has no columns and the main padding is unchanged', async () => {
    setWidth(390)
    await renderAt('/')
    expect(columns()).toBeNull()
    expect(screen.getByRole('main')).toHaveClass('px-2.5', 'pt-3', 'pb-[var(--phone-bottom-clearance)]')
    expect(screen.getByRole('main')).not.toHaveClass('max-w-[560px]')
  })

  it('other screens keep one wide column for now (the profile, post page and people widths come with MN.5)', async () => {
    setWidth(1280)
    await renderAt('/people')
    expect(columns()).toBeNull()
    expect(screen.getByRole('main')).toHaveClass('mx-auto', 'max-w-[1176px]')
  })

  it('the three columns mirror in Hebrew through the grid: the same DOM order, no physical sides', async () => {
    await initI18n('he')
    setWidth(1280)
    await renderAt('/')
    expect(columns()!.outerHTML).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/)
    await initI18n('en')
  })
})

describe('tapping Feed on the home screen (SPEC 6.1)', () => {
  const scrollTo = vi.fn()
  beforeEach(() => {
    scrollTo.mockClear()
    vi.stubGlobal('scrollTo', scrollTo)
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    [390, 'Feed'],
    [1280, 'Feed'],
  ])('at %i px %s scrolls to the top and keeps the URL', async (width, name) => {
    setWidth(width)
    const router = await renderAt('/?tab=friends')
    const { key } = router.state.location
    scrollTo.mockClear()
    await userEvent.click(screen.getByRole('link', { name }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 })
    expect(router.state.location.key).toBe(key)
    expect(router.state.location.search).toBe('?tab=friends')
  })

  it.each([390, 1280])('at %i px the logo scrolls to the top and keeps the URL', async (width) => {
    setWidth(width)
    const router = await renderAt('/?tab=friends')
    const { key } = router.state.location
    scrollTo.mockClear()
    await userEvent.click(screen.getByRole('link', { name: 'PromptPit' }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 })
    expect(router.state.location.key).toBe(key)
    expect(router.state.location.search).toBe('?tab=friends')
  })

  it('the logo from another page just navigates home', async () => {
    setWidth(1280)
    const router = await renderAt('/people')
    await userEvent.click(screen.getByRole('link', { name: 'PromptPit' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(scrollTo).not.toHaveBeenCalledWith({ top: 0 })
  })

  it.each([
    [390, 'Feed'],
    [1280, 'Feed'],
  ])('at %i px %s from another page just navigates home', async (width, name) => {
    setWidth(width)
    const router = await renderAt('/people')
    await userEvent.click(screen.getByRole('link', { name }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(scrollTo).not.toHaveBeenCalledWith({ top: 0 })
  })
})

describe('routes', () => {
  const cases: [string, string][] = [
    ['/', 'Feed'],
    ['/p/abc', 'Post'],
    ['/compose', 'New post'],
    ['/people', 'People'],
    ['/u/maya', 'Profile'],
    ['/alerts', 'Alerts'],
    ['/messages', 'Messages'],
    ['/messages/new', 'New group'],
    ['/messages/to/omar', 'Messages'],
    ['/messages/c1', 'Messages'],
    ['/messages/c1/info', 'Group info'],
    ['/market', 'Market'],
    ['/settings', 'Settings'],
    ['/nope/nothing', 'Page not found'],
  ]
  it.each(cases)('%s shows the h1 "%s"', async (path, title) => {
    setWidth(390)
    await renderAt(path)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it('an unknown address shows the lost Pit, the explanation and Back to feed', async () => {
    setWidth(390)
    await renderAt('/nope/nothing')
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="lost"]')).not.toBeNull()
    expect(screen.getByText('Page not found').tagName).toBe('H1')
    expect(screen.getByRole('link', { name: 'Back to feed' })).toHaveAttribute('href', '/')
  })

  it.each([
    ['/welcome', 'Welcome to PromptPit'],
    ['/welcome/create', 'Create account'],
  ])('signed out, %s shows the h1 "%s"', async (path, title) => {
    server.use(signedOut())
    setWidth(390)
    await renderAt(path)
    // The sign-in layout's <main> is up before the session answers; the page inside waits for that answer.
    expect(await screen.findByRole('heading', { level: 1, name: title }, { timeout: 5000 })).toBeInTheDocument()
  })

  it('/welcome* uses the auth layout without navigation', async () => {
    server.use(signedOut())
    setWidth(390)
    await renderAt('/welcome')
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('not-found keeps the shell and links back to the feed', async () => {
    setWidth(390)
    await renderAt('/nope')
    expect(screen.getByRole('link', { name: 'Back to feed' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('the skip link focuses <main>', async () => {
    setWidth(390)
    await renderAt('/')
    await userEvent.click(screen.getByRole('link', { name: 'Skip to content' }))
    expect(screen.getByRole('main')).toHaveFocus()
    await act(async () => {})
  })
})
