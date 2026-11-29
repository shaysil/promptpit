import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { initI18n } from '@/i18n'
import { Providers } from './providers'
import { routes } from './router'

beforeAll(async () => {
  await initI18n('en')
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

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
  return router
}

const NAV_ORDER = ['Feed', 'People', 'Post', 'Alerts', 'Profile']

describe('phone layout (< 640 px)', () => {
  it('shows the top bar and a bottom nav with the five items in order', () => {
    setWidth(390)
    renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const labels = within(nav)
      .getAllByRole('link')
      .map((a) => a.textContent)
    expect(labels).toEqual(NAV_ORDER)
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
  })

  it('Post links to the full-screen /compose', () => {
    setWidth(390)
    renderAt('/')
    expect(screen.getByRole('link', { name: 'Post' })).toHaveAttribute('href', '/compose')
  })

  it('marks the current item and hides the Alerts badge when nothing is unread', () => {
    setWidth(390)
    renderAt('/people')
    expect(screen.getByRole('link', { name: 'People' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Feed' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Alerts' })).toHaveTextContent(/^Alerts$/)
  })
})

describe('tablet layout (640-1023 px)', () => {
  it('shows an icon rail with five named items and opens the compose overlay for Post', async () => {
    setWidth(800)
    const router = renderAt('/people?tab=x')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    for (const name of ['Feed', 'People', 'Alerts', 'Profile', 'Settings']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument()
    }
    await userEvent.click(within(nav).getByRole('button', { name: 'Post' }))
    expect(await screen.findByRole('dialog', { name: 'New post' }, { timeout: 8000 })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/people')
    expect(router.state.location.search).toBe('?tab=x&view=compose')
  })
})

describe('desktop layout (>= 1024 px)', () => {
  it('shows the side nav, the right rail and no bottom bar', () => {
    setWidth(1280)
    renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'PromptPit' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: /Demo user/ })).toHaveAttribute('href', '/settings')
    const rail = screen.getByRole('complementary', { name: 'Sidebar' })
    expect(within(rail).getByRole('heading', { name: 'Friend requests' })).toBeInTheDocument()
    expect(within(rail).getByRole('heading', { name: 'People in your cohort' })).toBeInTheDocument()
    expect(screen.queryByRole('banner')).toBeNull()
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
  it.each(cases)('%s shows the h1 "%s"', (path, title) => {
    setWidth(390)
    renderAt(path)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it('/welcome* uses the auth layout without navigation', () => {
    setWidth(390)
    renderAt('/welcome')
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('not-found keeps the shell and links back to the feed', () => {
    setWidth(390)
    renderAt('/nope')
    expect(screen.getByRole('link', { name: 'Back to feed' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('the skip link focuses <main>', async () => {
    setWidth(390)
    renderAt('/')
    await userEvent.click(screen.getByRole('link', { name: 'Skip to content' }))
    expect(screen.getByRole('main')).toHaveFocus()
    await act(async () => {})
  })
})
