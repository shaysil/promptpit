// The Profile item of the two bars is a menu: My profile, Settings, Sign out (SPEC §6.1). The whole app over the real
// HTTP data layer, with msw as the server.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { Toaster } from '@/components/ui/sonner'
import { DataProvider, createHttpDataLayer } from '@/data'
import { PATHS, data, failure, fakeAuth, record, server, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import i18n, { initI18n } from '@/i18n'

let auth: ReturnType<typeof fakeAuth>
let seen: Seen[]
const original = window.matchMedia
const OFFLINE = "You're offline. Try again when you're back online."
const FAILED = 'Something went wrong. Try again.'

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await Promise.all([
    import('@/app/layouts/ProfileMenuPopup'),
    import('@/features/auth-ui/WelcomePage'),
    import('@/features/people/PeoplePage'),
    import('@/features/alerts/AlertsPage'),
    import('@/features/profile/ProfilePage'),
    import('@/features/settings/SettingsPage'),
  ])
})
afterAll(() => server.close())
beforeEach(async () => {
  await initI18n('en')
  auth = fakeAuth()
  server.use(
    ...auth.handlers,
    http.get(`*${PATHS.users}`, () => data([])),
    http.get(`*${PATHS.incoming}`, () => data([])),
    http.get(`*${PATHS.unread}`, () => data({ count: 0 })),
    http.get(`*${PATHS.notifications}`, () => data({ items: [] })),
  )
  seen = record()
})
afterEach(async () => {
  toast.dismiss()
  server.resetHandlers()
  server.events.removeAllListeners()
  localStorage.clear()
  window.matchMedia = original
  await initI18n('en')
})

/** Only `min-width` queries matter to the shell. */
function setWidth(width: number) {
  window.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query)
    return {
      matches: min ? width >= Number(min[1]) : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    } as unknown as MediaQueryList
  }) as typeof window.matchMedia
}

function open(width: number, path = '/people', history: string[] = [path]) {
  setWidth(width)
  const queryClient = new QueryClient()
  const layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  const router = createMemoryRouter(routes, { initialEntries: history, initialIndex: history.length - 1 })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <Toaster />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  const url = () => router.state.location.pathname
  return { router, url }
}

const nav = () => screen.getByRole('navigation', { name: i18n.t('app.mainNavigation') })
const profileItem = async () => {
  await screen.findByRole('main')
  return within(nav()).getByRole('button', { name: i18n.t('nav.profile') })
}
const item = (name: string) => screen.getByRole('menuitem', { name })
const menu = () => screen.queryByRole('menu')
const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const signOuts = () => seen.filter((r) => r.method === 'POST' && r.path === PATHS.signOut)

async function openMenu() {
  const trigger = await profileItem()
  await userEvent.click(trigger)
  await screen.findByRole('menu')
  return trigger
}

describe.each([
  [390, 'phone tab bar', 'top'],
  [1280, 'top bar', 'bottom'],
] as const)('the Profile menu at %i px (%s)', (width, _bar, side) => {
  it('the Profile item is a menu button with the 28 px avatar, and opens the menu without leaving the page', async () => {
    const { url } = open(width)
    const trigger = await profileItem()
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger.querySelector('[data-slot="avatar"]')).toHaveClass('size-7')
    expect(trigger.querySelector('svg')).toBeNull()
    expect(within(nav()).queryByRole('link', { name: 'Profile' })).toBeNull()
    await userEvent.click(trigger)
    const popup = await screen.findByRole('menu')
    // The plain button gave way to the menu's own trigger (it loads on the first touch, SPEC §10.2).
    expect(await profileItem()).toHaveAttribute('aria-expanded', 'true')
    expect(url()).toBe('/people')
    // Away from the screen edge it sits on, lined up with the item's inline-end.
    expect(popup).toHaveAttribute('data-side', side)
    expect(popup).toHaveAttribute('data-align', 'end')
  })

  it('has My profile, Settings and Sign out in that order, two of them real links, all at least 44 px with an icon', async () => {
    open(width)
    await openMenu()
    const items = screen.getAllByRole('menuitem')
    expect(items.map((el) => el.textContent)).toEqual(['My profile', 'Settings', 'Sign out'])
    expect(item('My profile').tagName).toBe('A')
    expect(item('My profile')).toHaveAttribute('href', '/u/me')
    expect(item('Settings').tagName).toBe('A')
    expect(item('Settings')).toHaveAttribute('href', '/settings')
    for (const el of items) {
      expect(el).toHaveClass('min-h-11')
      expect(el.querySelector('svg.lucide')).toHaveAttribute('aria-hidden', 'true')
      expect(el.className).not.toMatch(/\bbg-brand\b/)
    }
    expect(item('Sign out').querySelector('svg')).toHaveClass('rtl:-scale-x-100')
  })

  it.each([
    ['My profile', '/u/me', 'Profile'],
    ['Settings', '/settings', 'Settings'],
  ])('%s goes to %s, closes the menu and moves focus to the page', async (name, path, title) => {
    const { url } = open(width)
    await openMenu()
    await userEvent.click(item(name))
    await heading(title)
    expect(url()).toBe(path)
    await waitFor(() => expect(menu()).toBeNull())
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
    expect(signOuts()).toHaveLength(0)
  })

  it('Sign out asks the repository once, with no confirmation, and ends on plain /welcome', async () => {
    const { url } = open(width)
    await openMenu()
    await userEvent.click(item('Sign out'))
    await heading('Welcome to PromptPit')
    expect(url()).toBe('/welcome')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(menu()).toBeNull()
    expect(signOuts()).toHaveLength(1)
  })

  it('while signing out the item is held, also in a reopened menu, so there is no second request', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.post(`*${PATHS.signOut}`, async () => {
        await gate
        auth.set(null)
        return HttpResponse.json({ success: true })
      }),
    )
    open(width)
    await openMenu()
    await userEvent.click(item('Sign out'))
    await waitFor(() => expect(item('Sign out')).toHaveAttribute('aria-disabled', 'true'))
    await userEvent.click(item('Sign out'), { pointerEventsCheck: 0 })
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(menu()).toBeNull())
    await userEvent.click(await profileItem())
    await screen.findByRole('menu')
    expect(item('Sign out')).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(item('Sign out'), { pointerEventsCheck: 0 })
    expect(signOuts()).toHaveLength(1)
    await act(async () => release())
    await heading('Welcome to PromptPit')
    expect(signOuts()).toHaveLength(1)
  })

  it.each([
    ['a server error', () => failure(500, 'server_error'), FAILED],
    ['no network', () => HttpResponse.error(), OFFLINE],
  ])('reports %s, stays signed in and can try again', async (_name, reply, message) => {
    server.use(http.post(`*${PATHS.signOut}`, reply, { once: true }))
    const { url } = open(width)
    await openMenu()
    await userEvent.click(item('Sign out'))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(url()).toBe('/people')
    await waitFor(() => expect(item('Sign out')).not.toHaveAttribute('aria-disabled', 'true'))
    await userEvent.click(item('Sign out'))
    await heading('Welcome to PromptPit')
    expect(signOuts()).toHaveLength(2)
  })

  it.each([
    ['Enter', '{Enter}', 'My profile'],
    ['Space', ' ', 'My profile'],
    ['ArrowDown', '{ArrowDown}', 'My profile'],
    ['ArrowUp', '{ArrowUp}', 'Sign out'],
  ])('%s on the item opens the menu with focus inside, and Escape gives focus back', async (_key, keys, focused) => {
    open(width)
    const trigger = await profileItem()
    trigger.focus()
    await userEvent.keyboard(keys)
    await waitFor(() => expect(item(focused)).toHaveFocus())
    expect(await profileItem()).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(menu()).toBeNull())
    const after = await profileItem()
    expect(after).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => expect(after).toHaveFocus())
  })

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('arrows move through the items and %s follows a link', async (_key, keys) => {
    const { url } = open(width)
    ;(await profileItem()).focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(item('My profile')).toHaveFocus())
    await userEvent.keyboard('{ArrowDown}')
    await waitFor(() => expect(item('Settings')).toHaveFocus())
    await userEvent.keyboard('{ArrowDown}')
    await waitFor(() => expect(item('Sign out')).toHaveFocus())
    await userEvent.keyboard('{ArrowUp}')
    await waitFor(() => expect(item('Settings')).toHaveFocus())
    await userEvent.keyboard(keys)
    await heading('Settings')
    expect(url()).toBe('/settings')
    await waitFor(() => expect(menu()).toBeNull())
  })

  it('Back leaves the page and takes the menu with it; opening it adds no history entry', async () => {
    const { router, url } = open(width, '/people', ['/alerts', '/people'])
    await openMenu()
    expect(router.state.location.pathname).toBe('/people')
    expect(router.state.historyAction).toBe('POP')
    await act(() => router.navigate(-1))
    await heading('Alerts')
    expect(url()).toBe('/alerts')
    await waitFor(() => expect(menu()).toBeNull())
    await act(() => router.navigate(1))
    await heading('People')
    expect(menu()).toBeNull()
  })

  // No focus move involved (the path stays): only the location changing closes the menu.
  it.each([
    ['a search change', (router: ReturnType<typeof open>['router']) => router.navigate('/people?x=1')],
    ['a replace', (router: ReturnType<typeof open>['router']) => router.navigate('/people', { replace: true })],
  ])('closes the menu on %s, the page staying where it is', async (_name, go) => {
    const { router, url } = open(width)
    const trigger = await openMenu()
    const key = router.state.location.key
    await act(() => go(router))
    expect(router.state.location.key).not.toBe(key)
    expect(url()).toBe('/people')
    await waitFor(() => expect(menu()).toBeNull())
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('a sign-out started from Settings holds the menu\'s Sign out too: one request in all', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.post(`*${PATHS.signOut}`, async () => {
        await gate
        auth.set(null)
        return HttpResponse.json({ success: true })
      }),
    )
    open(width, '/settings')
    await heading('Settings')
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    await openMenu()
    await waitFor(() => expect(item('Sign out')).toHaveAttribute('aria-disabled', 'true'))
    await userEvent.click(item('Sign out'), { pointerEventsCheck: 0 })
    expect(signOuts()).toHaveLength(1)
    await act(async () => release())
    await heading('Welcome to PromptPit')
    expect(signOuts()).toHaveLength(1)
  })

  it('is marked as the current item on your own profile only', async () => {
    const { router } = open(width, '/u/me')
    const active = await profileItem()
    expect(active).toHaveAttribute('aria-current', 'page')
    expect(active).toHaveClass('font-semibold', width < 640 ? 'text-nav-on' : 'text-brand-text')
    expect(Boolean(active.querySelector('[data-slot="nav-active-bar"]'))).toBe(width >= 640)
    await act(() => router.navigate('/people'))
    await heading('People')
    const idle = await profileItem()
    expect(idle).not.toHaveAttribute('aria-current')
    expect(idle).toHaveClass('text-muted-foreground')
    expect(idle).not.toHaveClass('font-semibold')
    expect(idle.querySelector('[data-slot="nav-active-bar"]')).toBeNull()
  })

  it('is in Hebrew, right to left, with the sign-out arrow flipped and no physical sides', async () => {
    await initI18n('he')
    open(width)
    await openMenu()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['הפרופיל שלי', 'הגדרות', 'התנתקות'])
    expect(item('התנתקות').querySelector('svg')).toHaveClass('rtl:-scale-x-100')
    expect(screen.getByRole('menu').outerHTML).not.toMatch(/\s(ml|mr|pl|pr)-|text-left|text-right/)
  })
})
