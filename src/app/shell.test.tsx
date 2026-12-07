import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { initI18n } from '@/i18n'
import { Providers } from './providers'
import { routes } from './router'

beforeAll(async () => {
  await initI18n('en')
  // Warm every lazy chunk (and the compose dialog) once, so no test pays the cold transform
  // inside the default 5 s timeout.
  await Promise.all([
    import('@/features/auth-ui/WelcomePage'),
    import('@/features/auth-ui/CheckEmailPage'),
    import('@/features/auth-ui/InvitePage'),
    import('@/features/auth-ui/OnboardingPage'),
    import('@/features/post-detail/PostDetailPage'),
    import('@/features/composer/ComposerPage'),
    import('@/features/composer/ComposeOverlay'),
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

const NAV_ORDER = ['Feed', 'People', 'Alerts', 'Profile']

describe('breakpoints', () => {
  it.each([
    [639, 'phone'],
    [640, 'tablet'],
    [1023, 'tablet'],
    [1024, 'desktop'],
  ])('at %i px only the %s navigation is mounted', async (width, kind) => {
    setWidth(width)
    await renderAt('/')
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(Boolean(screen.queryByRole('banner'))).toBe(kind === 'phone')
    expect(Boolean(screen.queryByRole('complementary'))).toBe(kind === 'desktop')
    // New post is a floating link on phones (full-screen /compose, outside the tab bar) and a dialog button in
    // the rail or side nav on tablet and desktop.
    expect(Boolean(screen.queryByRole('link', { name: 'New post' }))).toBe(kind === 'phone')
    expect(Boolean(within(nav).queryByRole('link', { name: 'New post' }))).toBe(false)
    expect(Boolean(within(nav).queryByRole('button', { name: 'New post' }))).toBe(kind !== 'phone')
    // The side nav is the only one with the wordmark and visible labels.
    expect(Boolean(within(nav).queryByRole('link', { name: 'PromptPit' }))).toBe(kind === 'desktop')
  })
})

describe('phone layout (< 640 px)', () => {
  it('shows the top bar and a tab bar with the four items in order', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const labels = within(nav)
      .getAllByRole('link')
      .map((a) => a.textContent)
    expect(labels).toEqual(NAV_ORDER)
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
  })

  it('has no Post tab; the floating New post links to the full-screen /compose', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).queryByRole('link', { name: /post/i })).toBeNull()
    expect(screen.getByRole('link', { name: 'New post' })).toHaveAttribute('href', '/compose')
  })

  it('shows the floating New post on every main screen, and not on the full-screen composer', async () => {
    setWidth(390)
    for (const path of ['/', '/people', '/alerts', '/u/maya', '/settings', '/p/abc']) {
      const { unmount } = await renderUnmountable(path)
      expect(screen.getByRole('link', { name: 'New post' }), path).toBeInTheDocument()
      unmount()
    }
    const { unmount } = await renderUnmountable('/compose')
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
    unmount()
  })

  it('hides the floating New post behind the compose overlay (and any registered viewer)', async () => {
    setWidth(390)
    await renderAt('/?view=compose')
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
  })

  it('pads the page so the last row scrolls clear of the tab bar and the floating button', async () => {
    setWidth(390)
    await renderAt('/people')
    expect(screen.getByRole('main')).toHaveClass('pb-[var(--phone-bottom-clearance)]')
  })

  it('opening the composer from the floating button goes to /compose and drops the button', async () => {
    setWidth(390)
    const router = await renderAt('/people')
    await userEvent.click(screen.getByRole('link', { name: 'New post' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/compose'))
    await screen.findByRole('heading', { level: 1, name: 'New post' })
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
  })

  it('is a 64 px tab bar with a 1 px top line, and the top bar has the wordmark and the user', async () => {
    setWidth(390)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveClass('border-t', 'border-line', 'bg-panel')
    expect(within(nav).getByRole('list')).toHaveClass('h-[calc(var(--tabbar-h)-1px)]', 'grid-cols-4')
    const bar = screen.getByRole('banner')
    expect(within(bar).getByRole('link', { name: 'PromptPit' })).toHaveClass('text-wordmark')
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

  it('on tablet /compose keeps the rail', async () => {
    setWidth(800)
    await renderAt('/compose')
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })
})

describe('focus on route change (SPEC 10.1)', () => {
  it('moves focus to <main> when navigating from the auth layout into the shell', async () => {
    setWidth(390)
    const router = await renderAt('/welcome')
    await act(() => router.navigate('/'))
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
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
    const router = await renderAt('/welcome')
    expect(screen.getByRole('main')).not.toHaveFocus()
    await act(() => router.navigate('/invite'))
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

  it('is absent where the rail is', async () => {
    setWidth(800)
    await renderAt('/compose')
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
  })
})

describe('tablet layout (640-1023 px)', () => {
  it('shows an icon rail with four named items and opens the compose overlay for New post', async () => {
    setWidth(800)
    const router = await renderAt('/people?tab=x')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    for (const name of ['Feed', 'People', 'Alerts', 'Profile', 'Settings']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument()
    }
    expect(within(nav).queryByRole('link', { name: 'Post' })).toBeNull()
    await userEvent.click(within(nav).getByRole('button', { name: 'New post' }))
    expect(await screen.findByRole('dialog', { name: 'New post' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/people')
    expect(router.state.location.search).toBe('?tab=x&view=compose')
  })

  it('has no floating New post, and no New post button on /compose', async () => {
    setWidth(800)
    const first = await renderUnmountable('/people')
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
    first.unmount()
    await renderAt('/compose')
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull()
  })
})

describe('desktop layout (>= 1024 px)', () => {
  it('shows the side nav, the right rail and no bottom bar', async () => {
    setWidth(1280)
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'PromptPit' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: /Demo user/ })).toHaveAttribute('href', '/settings')
    const rail = screen.getByRole('complementary', { name: 'Sidebar' })
    expect(within(rail).getByRole('heading', { name: 'Friend requests' })).toBeInTheDocument()
    expect(within(rail).getByRole('heading', { name: 'People in your cohort' })).toBeInTheDocument()
    expect(screen.queryByRole('banner')).toBeNull()
    // Accent New post with its label, between the nav and the user; the cards are on --surface.
    const post = within(nav).getByRole('button', { name: 'New post' })
    expect(post).toHaveClass('bg-brand')
    expect(post).toHaveTextContent('New post')
    expect(within(rail).getByRole('heading', { name: 'Friend requests' }).closest('section')).toHaveClass(
      'bg-surface',
      'rounded-bubble',
    )
    expect(screen.queryByRole('link', { name: 'New post' })).toBeNull()
  })

  it('opens the compose overlay once from New post, and not again while it is open', async () => {
    setWidth(1280)
    const router = await renderAt('/people')
    const post = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'New post' })
    await userEvent.click(post)
    expect(await screen.findByRole('dialog', { name: 'New post' })).toBeInTheDocument()
    expect(router.state.location.search).toBe('?view=compose')
    const key = router.state.location.key
    // The dialog is modal, so the user cannot click behind it; a programmatic click must still be a no-op.
    post.click()
    await act(async () => {})
    expect(router.state.location.key).toBe(key)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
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
    ['/welcome', 'Welcome to PromptPit'],
    ['/welcome/check-email', 'Check your email'],
    ['/invite', 'Enter your cohort code'],
    ['/onboarding', 'Set up your profile'],
    ['/nope/nothing', 'Page not found'],
  ]
  it.each(cases)('%s shows the h1 "%s"', async (path, title) => {
    setWidth(390)
    await renderAt(path)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it('/welcome* uses the auth layout without navigation', async () => {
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
