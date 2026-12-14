import { QueryClient, QueryClientProvider, focusManager, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { Outlet, createMemoryRouter, type NonIndexRouteObject } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/router'
import { DataProvider, createHttpDataLayer } from '@/data'
import { INFO, PATHS, fakeAuth, server } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import { RequireSession } from './RequireSession'

// MASCOT.md §5: inside the app Pit walks only on the app-start loading screen (it also walks on the sign-in pages, owner
// decision 2026-12-11, checked in auth.test.tsx). A MutationObserver watches the whole document from before
// the first render, so a walking Pit that shows for a single frame still counts.

const WALK = 'svg[data-expression="walk"]'
let auth: ReturnType<typeof fakeAuth>
let observer: MutationObserver
let walked: boolean

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'bypass' })
  await initI18n('en')
  await Promise.all([
    import('@/features/auth-ui/WelcomePage'),
    import('@/features/auth-ui/CreateAccountPage'),
    import('@/features/auth-ui/OnboardingPage'),
    import('@/features/post-detail/PostDetailPage'),
    import('@/features/composer/ComposerPage'),
    import('@/features/people/PeoplePage'),
    import('@/features/alerts/AlertsPage'),
    import('@/features/profile/ProfilePage'),
    import('@/features/settings/SettingsPage'),
  ])
})
afterAll(() => server.close())
beforeEach(async () => {
  Element.prototype.scrollIntoView = vi.fn()
  await initI18n('en')
  auth = fakeAuth()
  server.use(...auth.handlers)
  walked = false
  observer = new MutationObserver(() => {
    if (document.querySelector(WALK)) walked = true
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
})
afterEach(() => {
  observer.disconnect()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
  localStorage.clear()
})

function open(path: string) {
  const queryClient = new QueryClient()
  const layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>
        <ThemeProvider>
          <RouterProvider router={router} />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
}

/** The session answer, held until `release()`. */
function heldSession() {
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  server.use(
    http.get(`*${PATHS.session}`, async () => {
      await gate
      return HttpResponse.json({ user: { id: INFO.user.id }, session: { expiresAt: null } })
    }),
  )
  return release
}

const pageHeading = () => screen.findByRole('heading', { level: 1 })
const settle = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

describe('Pit walks only while the app starts', () => {
  it('shows the loading screen with Pit after 400 ms of waiting for the session, then the page replaces it at once', async () => {
    const release = heldSession()
    open('/alerts')
    // The start-up fallback hands over to the guard's screen once the page's code is in: the same status and text, but
    // new elements, so each step finds them afresh rather than holding on to one.
    await screen.findByRole('status', { name: 'Loading' })
    expect(document.querySelector(WALK)).toBeNull()
    await screen.findByText('Loading', { selector: 'p' }, { timeout: 2000 })
    expect(document.querySelector(WALK)).not.toBeNull()
    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Alerts' })).toBeInTheDocument()
    expect(document.querySelector(WALK)).toBeNull()
    expect(screen.queryByText('Loading', { selector: 'p' })).toBeNull()
  })

  // The timing (nothing before 400 ms) is checked with fake timers in LoadingScreen.test.tsx; here a slow machine cannot
  // make the test flaky, so only what happens once the page is up is asserted.
  it('shows no Pit once the page is up', async () => {
    open('/people')
    await screen.findByRole('heading', { level: 1, name: 'People' })
    walked = false
    await settle(500)
    expect(walked).toBe(false)
    expect(document.querySelector(WALK)).toBeNull()
  })

  it('a signed-out visitor sees Pit walk while waiting, then the sign-in page, where Pit keeps walking', async () => {
    auth.set(null)
    const release = heldSession()
    server.use(http.get(`*${PATHS.me}`, () => HttpResponse.json({ error: { code: 'unauthenticated', message: '' } }, { status: 401 })))
    open('/')
    await screen.findByText('Loading', { selector: 'p' }, { timeout: 2000 })
    expect(document.querySelector(WALK)).not.toBeNull()
    server.use(http.get(`*${PATHS.session}`, () => HttpResponse.json(null)))
    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome to PromptPit' })).toBeInTheDocument()
    expect(screen.queryByText('Loading', { selector: 'p' })).toBeNull()
    expect(document.querySelector(WALK)).not.toBeNull()
  })

  // App start is also the first page's code loading: the loading screen covers it, and the session is read meanwhile
  // rather than after it. When the code arrives first, Pit keeps walking without a gap until the session answers.
  it('shows the loading screen while the first page loads, reading the session meanwhile, with no gap after', async () => {
    const release = heldSession()
    let asked = 0
    server.events.on('request:start', ({ request }) => {
      if (new URL(request.url).pathname === PATHS.session) asked += 1
    })
    let loadPage!: () => void
    const code = new Promise<void>((resolve) => (loadPage = resolve))
    const root = routes[0] as NonIndexRouteObject
    const router = createMemoryRouter(
      [
        {
          ...root,
          children: [
            {
              element: (
                <RequireSession>
                  <Outlet />
                </RequireSession>
              ),
              children: [
                {
                  path: 'slow',
                  lazy: async () => {
                    await code
                    return { Component: () => <h1>Slow page</h1> }
                  },
                },
              ],
            },
          ],
        },
      ],
      { initialEntries: ['/slow'] },
    )
    const queryClient = new QueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={createHttpDataLayer({ queryClient, demoEnabled: false })}>
          <RouterProvider router={router} />
        </DataProvider>
      </QueryClientProvider>,
    )
    expect(router.state.initialized).toBe(false)
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    await screen.findByText('Loading', { selector: 'p' }, { timeout: 2000 })
    expect(document.querySelector(WALK)).not.toBeNull()
    expect(asked).toBe(1)
    expect(router.state.initialized).toBe(false)

    let gone = false
    const gap = new MutationObserver(() => {
      if (!document.querySelector(WALK)) gone = true
    })
    gap.observe(document.body, { childList: true, subtree: true })
    try {
      loadPage()
      await act(async () => {
        await code
      })
      await waitFor(() => expect(router.state.initialized).toBe(true))
      await settle(50)
      expect(screen.getAllByRole('status', { name: 'Loading' })).toHaveLength(1)
      expect(document.querySelector(WALK)).not.toBeNull()
      expect(gone).toBe(false)
    } finally {
      gap.disconnect()
    }
    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Slow page' })).toBeInTheDocument()
    expect(document.querySelector(WALK)).toBeNull()
    // The guard used the read the fallback started; it did not ask again.
    expect(asked).toBe(1)
  })

  it('on /onboarding the loading screen stands alone: no auth card around it and one wordmark', async () => {
    auth.set({ ...INFO, onboarded: false })
    const release = heldSession()
    open('/onboarding')
    await screen.findByText('Loading', { selector: 'p' }, { timeout: 2000 })
    const status = screen.getByRole('status', { name: 'Loading' })
    expect(document.querySelector('main')).toBeNull()
    expect(screen.getAllByText('PromptPit')).toHaveLength(1)
    expect(status).toContainElement(screen.getByText('PromptPit'))
    expect(status.parentElement?.closest('main')).toBeNull()
    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Set up your profile' })).toBeInTheDocument()
    expect(document.querySelector(WALK)).toBeNull()
  })

  // The pages themselves, once the session is known: none of them draws a walking Pit, not even for a frame.
  describe.each([
    ['the feed', '/', true],
    ['a post', '/p/p1', true],
    ['the composer', '/compose', true],
    ['People', '/people', true],
    ['a profile', '/u/maya', true],
    ['Alerts', '/alerts', true],
    ['Settings', '/settings', true],
    ['onboarding', '/onboarding', false],
  ] as const)('%s (%s)', (_name, path, onboarded) => {
    it('renders no walking Pit', async () => {
      if (!onboarded) auth.set({ ...INFO, onboarded: false })
      open(path)
      await pageHeading()
      // The start-up screen may have shown on a slow machine; what counts is the page itself.
      walked = false
      await settle(500)
      expect(walked).toBe(false)
      expect(document.querySelector(WALK)).toBeNull()
    })
  })
})

// A static guard: the walking expression is named in the loading screen, the sign-in layout, the mascot and the dev
// gallery, and nowhere else.
describe('where the walking Pit is named', () => {
  const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

  it('only the loading screen and the sign-in layout ask for it', () => {
    const uses = Object.entries(sources)
      .filter(([file]) => !/\.test\.tsx?$/.test(file) && !file.startsWith('/src/app/dev/') && file !== '/src/design/Mascot.tsx' && file !== '/src/design/MascotStill.tsx')
      .filter(([, text]) => /expression=(?:"walk"|\{\s*'walk'\s*\})|['"]walk['"]/.test(text))
      .map(([file]) => file)
    expect(uses.sort()).toEqual(['/src/app/layouts/SignInLayout.tsx', '/src/features/auth-ui/LoadingScreen.tsx'])
  })

  it('only RequireSession renders the loading screen', () => {
    const uses = Object.entries(sources)
      .filter(([file]) => !/\.test\.tsx?$/.test(file))
      .filter(([, text]) => /<LoadingScreen\b/.test(text))
      .map(([file]) => file)
    expect(uses).toEqual(['/src/features/auth-ui/RequireSession.tsx'])
  })
})
