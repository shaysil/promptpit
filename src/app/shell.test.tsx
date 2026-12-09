import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { PATHS, data, page, server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import { Providers } from './providers'
import { routes } from './router'

// The unread count is a placeholder (0) until the notifications repository exists, so tests set it.
const unread = vi.hoisted(() => ({ count: 0 }))
vi.mock('./layouts/useUnreadAlerts', () => ({ useUnreadAlerts: () => unread.count }))

// Every screen here is behind the route guard, so the server says someone is signed in.
const signedOut = () => http.get(`*${PATHS.session}`, () => HttpResponse.json(null))
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
// The home screen behind `/` reads the feed; here it is empty.
const emptyFeed = () => http.get(`*${PATHS.feed}`, () => data(page([]) as never))
beforeEach(() => server.use(...sessionHandlers(), emptyFeed()))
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
    import('@/features/settings/SettingsPage'),
    import('./NotFoundPage'),
  ])
})

const original = window.matchMedia

/** Makes matchMedia report the given min-width queries as matching. */
function setWidth(px: number) {
  window.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query)
    return {
      matches: min ? px >= Number(min[1]) : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    } as MediaQueryList
  }) as typeof window.matchMedia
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

const PHONE_ORDER = ['Feed', 'People', 'Post', 'Alerts', 'Profile'] // the phone's five tabs

/** Link names in order (the Profile tab's avatar initials are hidden from assistive tech, so not part of the name). */
function expectLinkNames(links: HTMLElement[], names: string[]) {
  expect(links).toHaveLength(names.length)
  links.forEach((link, i) => expect(link).toHaveAccessibleName(names[i]))
}

describe('breakpoints', () => {
  it.each([
    [639, 'phone'],
    [640, 'wide'],
    [1023, 'wide'],
    [1024, 'wide'],
    [1280, 'wide'],
  ])('at %i px there is one navigation and one top bar: the %s shell', async (width, kind) => {
    setWidth(width)
    await renderAt('/')
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const bar = screen.getByRole('banner')
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(within(bar).getByRole('link', { name: 'PromptPit' })).toHaveClass('text-title')
    // Phones: the tab bar below, and the top bar has the logo only. From 640 px the links are in the top bar.
    expect(bar.contains(nav)).toBe(kind === 'wide')
    expect(Boolean(within(bar).queryByRole('button', { name: 'New post' }))).toBe(kind === 'wide')
    expect(Boolean(within(bar).queryByRole('link', { name: 'Profile' }))).toBe(kind === 'wide')
    expect(Boolean(within(nav).queryByRole('link', { name: 'Post' }))).toBe(kind === 'phone')
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
  })
})

describe('phone layout (< 640 px)', () => {
  it('shows a logo-only top bar and a tab bar with the five items in order: Feed, People, Post, Alerts, Profile', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expectLinkNames(within(nav).getAllByRole('link'), PHONE_ORDER)
    const bar = screen.getByRole('banner')
    expect(within(bar).getAllByRole('link')).toHaveLength(1)
    expect(within(bar).queryByRole('button')).toBeNull()
    expect(bar.querySelector('[data-slot="avatar"]')).toBeNull()
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
  })

  it('the Post tab in the middle links to the full-screen /compose; there is no floating New post button', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const links = within(nav).getAllByRole('link')
    expect(links[2]).toHaveAccessibleName('Post')
    expect(links[2]).toHaveAttribute('href', '/compose')
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull()
  })

  it('has the five tabs on every main screen, and none on the full-screen composer', async () => {
    setWidth(390)
    for (const path of ['/', '/people', '/alerts', '/u/maya', '/settings', '/p/abc']) {
      const { unmount } = await renderUnmountable(path)
      const nav = screen.getByRole('navigation', { name: 'Main' })
      expect(within(nav).getAllByRole('link'), path).toHaveLength(5)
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
    const profile = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Profile' })
    expect(profile).toHaveAttribute('href', '/u/me')
    expect(profile.querySelector('[data-slot="avatar"]')).toHaveClass('size-7')
    expect(profile.querySelector('svg')).toBeNull()
  })

  it('is a 64 px tab bar with a 1 px top line under the page', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveClass('border-t', 'border-line', 'bg-panel', 'shadow-tabbar')
    expect(within(nav).getByRole('list')).toHaveClass('h-[calc(var(--tabbar-h)-1px)]', 'grid-cols-5')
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
    server.use(...sessionHandlers(), http.post(`*${PATHS.signIn}`, () => HttpResponse.json({ user: { id: 'me' } })))
    await userEvent.type(screen.getByLabelText('Email'), 'maya@example.test')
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

describe.each([800, 1280])('top bar layout at %i px', (width) => {
  it('has Home, People and Alerts in order, New post, the avatar to Profile, and no side columns', async () => {
    setWidth(width)
    await renderAt('/')
    const bar = screen.getByRole('banner')
    const nav = within(bar).getByRole('navigation', { name: 'Main' })
    expectLinkNames(within(nav).getAllByRole('link'), ['Home', 'People', 'Alerts'])
    const post = within(bar).getByRole('button', { name: 'New post' })
    expect(post).toHaveClass('bg-brand')
    expect(post).toHaveTextContent('New post')
    const me = within(bar).getByRole('link', { name: 'Profile' })
    expect(me).toHaveAttribute('href', '/u/me')
    expect(me).toHaveClass('size-11')
    expect(me.querySelector('[data-slot="avatar"]')).toBeInTheDocument()
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Post' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Feed' })).toBeNull()
  })

  it('marks the active link on --brand-soft and centres the content at most 1184 px wide', async () => {
    setWidth(width)
    await renderAt('/')
    expect(screen.getByRole('link', { name: 'Home' })).toHaveClass('bg-brand-soft', 'text-nav-on')
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'People' })).not.toHaveClass('bg-brand-soft')
    expect(screen.getByRole('main')).toHaveClass('mx-auto', 'max-w-[1184px]')
    expect(screen.getByRole('main').parentElement).toHaveClass('bg-page')
  })

  it('opens the compose overlay once from New post, keeping the query, and not again while it is open', async () => {
    setWidth(width)
    const router = await renderAt('/people?tab=x')
    const post = within(screen.getByRole('banner')).getByRole('button', { name: 'New post' })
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

  it('has no New post button on /compose', async () => {
    setWidth(width)
    await renderAt('/compose')
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull()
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
  ] as const)('shows 99 on the Alerts link (%s) beside New post and the avatar', async (lang, name) => {
    await initI18n(lang)
    unread.count = 99
    setWidth(640)
    await renderAt('/')
    const bar = screen.getByRole('banner')
    const alerts = within(bar).getByRole('link', { name })
    expect(within(alerts).getByText('99')).toBeVisible()
    expect(within(alerts).getByText('99').parentElement).toHaveClass('bg-brand')
    expect(bar.querySelector('[data-slot="avatar"]')).toBeInTheDocument()
  })
})

describe('the top-bar avatar', () => {
  const avatar = () => within(screen.getByRole('banner')).getByRole('link', { name: 'Profile' }).querySelector('[data-slot="avatar"]')

  it('has a --brand-mark ring on the own profile only', async () => {
    setWidth(1280)
    const router = await renderAt('/u/me')
    expect(avatar()).toHaveClass('ring-2', 'ring-brand-mark')
    await act(() => router.navigate('/people'))
    await waitFor(() => expect(avatar()).not.toHaveClass('ring-2'))
  })
})

describe('tapping Home or Feed on the home screen (SPEC 6.1)', () => {
  const scrollTo = vi.fn()
  beforeEach(() => {
    scrollTo.mockClear()
    vi.stubGlobal('scrollTo', scrollTo)
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    [390, 'Feed'],
    [1280, 'Home'],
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
    [1280, 'Home'],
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
    ['/settings', 'Settings'],
    ['/nope/nothing', 'Page not found'],
  ]
  it.each(cases)('%s shows the h1 "%s"', async (path, title) => {
    setWidth(390)
    await renderAt(path)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it.each([
    ['/welcome', 'Welcome to PromptPit'],
    ['/welcome/create', 'Create account'],
  ])('signed out, %s shows the h1 "%s"', async (path, title) => {
    server.use(signedOut())
    setWidth(390)
    await renderAt(path)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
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
