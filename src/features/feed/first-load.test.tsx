// The first load of the home screen (SPEC §10.2): the first feed page starts with the session read, a 401 on it still
// means "signed out", and what is not on the way to the first page waits for it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { createHttpDataLayer, DataProvider } from '@/data'
import { PATHS, ME, data, failure, page, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import { armFirstContentGate, markFirstContent } from '@/lib/first-content'

let seen: Seen[]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await Promise.all([import('@/features/auth-ui/WelcomePage'), import('./ProfileSummary'), import('./SideColumn')])
})
afterAll(() => server.close())
beforeEach(() => {
  seen = record()
})
afterEach(() => {
  markFirstContent()
  server.resetHandlers()
  server.events.removeAllListeners()
  localStorage.clear()
})

const providers = () => http.get(`*${PATHS.providers}`, () => HttpResponse.json({ providers: [] }))
const columns = () => [
  http.get(`*${PATHS.userFriends}`, () => data([])),
  http.get(`*${PATHS.userPostCounts}`, () => data({ prompts: 0, projects: 0, posts: 0 })),
  http.get(`*${PATHS.friendSuggestions}`, () => data([])),
  // What the shell reads on its own.
  http.get(`*${PATHS.incoming}`, () => data([])),
  http.get(`*${PATHS.unread}`, () => data({ count: 0 })),
  http.get(`*${PATHS.notifications}`, () => data({ items: [] })),
]

function open(path: string) {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient, demoEnabled: false })}>
        <ThemeProvider>
          <RouterProvider router={router} />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>,
  )
  return router
}

const asked = (part: string) => seen.some((s) => s.path.includes(part))

describe('the first feed page and a 401', () => {
  it('a feed that answers 401 sends the person to /welcome with the way back, as a 401 always does', async () => {
    localStorage.setItem('pp.signedIn', 'me')
    server.use(
      ...sessionHandlers(),
      providers(),
      http.get(`*${PATHS.feed}`, () => failure(401, 'unauthenticated')),
    )
    const router = open('/?tab=friends')
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'))
    expect(router.state.location.search).toBe('?next=%2F%3Ftab%3Dfriends')
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome to PromptPit' })).toBeInTheDocument()
  })

  it('the page is asked for once for the person the device remembers, and shown when the session answers', async () => {
    localStorage.setItem('pp.signedIn', ME.id)
    server.use(...sessionHandlers(), providers(), ...columns(), http.get(`*${PATHS.feed}`, () => data(page([post('p1', { caption: 'Early page' })], { authors: { me: ME } }) as never)))
    open('/')
    expect(await screen.findByText('Early page')).toBeInTheDocument()
    expect(seen.filter((s) => s.path.startsWith(PATHS.feed) && s.path.includes('filter=all'))).toHaveLength(1)
  })
})

describe('with the gate armed, what is not on the way to the first page waits for it', () => {
  it('the side columns read counts, friends and suggestions only after the first page is shown', async () => {
    armFirstContentGate()
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    server.use(
      ...sessionHandlers(),
      providers(),
      ...columns(),
      http.get(`*${PATHS.feed}`, async () => {
        await held
        return data(page([post('p1', { caption: 'First page' })], { authors: { me: ME } }) as never)
      }),
    )
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: /min-width:\s*(\d+)px/.test(query) ? 1280 >= Number(/(\d+)px/.exec(query)![1]) : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    try {
      open('/')
      // The page is still out: nothing beside it has been asked for.
      await waitFor(() => expect(asked(PATHS.feed)).toBe(true))
      await new Promise((resolve) => setTimeout(resolve, 150))
      expect(asked('/friends/suggestions')).toBe(false)
      expect(seen.some((s) => /\/users\/[^/]+\/friends/.test(s.path))).toBe(false)
      expect(asked('filter=projects')).toBe(false)
      release()
      expect(await screen.findByText('First page')).toBeInTheDocument()
      // The first page has been shown: the gate opened with it, so the reads have started by now.
      await waitFor(() => expect(seen.some((s) => /\/users\/[^/]+\/friends/.test(s.path))).toBe(true))
      await waitFor(() => expect(asked('filter=projects')).toBe(true))
      await waitFor(() => expect(asked('/friends/suggestions')).toBe(true))
      // And none of them went out before the page: the page request is the first read after the session.
      const order = seen.map((s) => s.path)
      const feed = order.findIndex((p) => p.startsWith(PATHS.feed) && p.includes('filter=all'))
      const firstSide = order.findIndex((p) => /\/users\/[^/]+\/friends|filter=projects|suggestions/.test(p))
      expect(feed).toBeGreaterThanOrEqual(0)
      expect(firstSide).toBeGreaterThan(feed)
    } finally {
      window.matchMedia = original
    }
  })
})
