import { act, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { Providers } from './providers'
import { routes } from './router'

// A page inside the app shell whose code fails to load: the problem state shows inside the shell, which stays, and the
// route change still puts the focus on the shell's <main> (SPEC §10.1).

vi.mock('@/features/people/PeoplePage', () => {
  throw new TypeError('Failed to fetch dynamically imported module: /src/features/people/PeoplePage.tsx')
})
vi.mock('./layouts/useUnreadAlerts', () => ({ useUnreadAlerts: () => 0 }))

beforeAll(() => server.listen({ onUnhandledFrame: 'bypass' }))
afterAll(() => server.close())
beforeEach(async () => {
  server.use(...sessionHandlers())
  await initI18n('en')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  server.resetHandlers()
  vi.restoreAllMocks()
})

describe('a page that fails to load inside the shell', () => {
  it('shows the problem state in the shell, with the navigation still there and <main> focused', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/nope'] })
    render(
      <Providers>
        <RouterProvider router={router} />
      </Providers>,
    )
    await screen.findByRole('link', { name: en.notFound.backToFeed })
    await act(() => router.navigate('/people'))
    expect(await screen.findByText(en.states.loadError)).toBeInTheDocument()
    await waitFor(() => expect(document.querySelector('svg[data-expression="error"] [data-pit="body"]')).not.toBeNull())
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    const main = screen.getByRole('main')
    expect(main).toContainElement(screen.getByText(en.states.loadError))
    expect(screen.getAllByRole('main')).toHaveLength(1)
    // A page that did not load has no title of its own: the state is the screen's one h1 (WCAG 2.4.6).
    expect(screen.getByRole('heading', { level: 1, name: en.states.loadError })).toBeInTheDocument()
    expect(main).toHaveFocus()
    expect(screen.getByRole('button', { name: en.states.retry })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.notFound.backToFeed })).toHaveAttribute('href', '/')
  })
})
