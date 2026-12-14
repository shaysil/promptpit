import { onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, type NonIndexRouteObject } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { Providers } from './providers'
import { routes } from './router'

// MASCOT.md §3, PLAN MP: a route whose code (or loader) fails to load shows the Pit state, never React Router's default
// "Unexpected Application Error" page: `offline` with its hint when the browser is offline, otherwise `error`; Retry
// reloads the page.

beforeAll(() => server.listen({ onUnhandledFrame: 'bypass' }))
afterAll(() => server.close())
beforeEach(async () => {
  server.use(...sessionHandlers())
  await initI18n('en')
  // React Router reports the caught error on the console; that is expected here.
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  server.resetHandlers()
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

const chunkError = () => new TypeError('Failed to fetch dynamically imported module: /src/features/people/PeoplePage.tsx')

/** The app's root route (its layout, fallback and error element) over a home page and routes that fail to load. */
function open(path: string) {
  const root = routes[0] as NonIndexRouteObject
  const router = createMemoryRouter(
    [
      {
        ...root,
        children: [
          { index: true, element: <h1>Home</h1> },
          { path: 'lazy', lazy: () => Promise.reject(chunkError()) },
          {
            path: 'loader',
            loader: () => {
              throw chunkError()
            },
            element: <h1>Never</h1>,
          },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
  return router
}

// The Pit is a lazy chunk (SPEC §10.2) with an empty box in its place: `pit` finds the box, `drawn` waits for the drawing.
const pit = (expression: string) => document.querySelector(`svg[data-expression="${expression}"]`)
const drawn = (expression: string) =>
  waitFor(() => expect(document.querySelector(`svg[data-expression="${expression}"] [data-pit="body"]`)).not.toBeNull())

describe('route error element', () => {
  it('online, a page whose code fails to load shows the error Pit, the message and Retry', async () => {
    const router = open('/')
    await screen.findByRole('heading', { name: 'Home' })
    await act(() => router.navigate('/lazy'))
    expect(await screen.findByText(en.states.loadError)).toBeInTheDocument()
    await drawn('error')
    expect(pit('offline')).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent(en.states.loadError)
    expect(screen.getByRole('button', { name: en.states.retry })).toBeInTheDocument()
    expect(screen.queryByText(/Unexpected Application Error/i)).toBeNull()
    expect(screen.getByRole('main')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.notFound.backToFeed })).toHaveAttribute('href', '/')
  })

  it('takes the focus on its <main>, so it does not fall to the page body (SPEC §10.1)', async () => {
    const router = open('/')
    await screen.findByRole('heading', { name: 'Home' })
    await act(() => router.navigate('/lazy'))
    await screen.findByText(en.states.loadError)
    const main = screen.getByRole('main')
    expect(main).toHaveAttribute('id', 'main-content')
    expect(main).toHaveAttribute('tabindex', '-1')
    expect(main).toHaveFocus()
  })

  it('Back to feed leaves it for the feed, without a reload', async () => {
    open('/lazy')
    await userEvent.click(await screen.findByRole('link', { name: en.notFound.backToFeed }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
    expect(screen.queryByText(en.states.loadError)).toBeNull()
  })

  it('offline, it shows the offline Pit, the title, the hint and Retry', async () => {
    const router = open('/')
    await screen.findByRole('heading', { name: 'Home' })
    onlineManager.setOnline(false)
    await act(() => router.navigate('/lazy'))
    expect(await screen.findByText(en.states.offline)).toBeInTheDocument()
    expect(screen.getByText(en.states.offlineHint)).toBeInTheDocument()
    await drawn('offline')
    expect(pit('error')).toBeNull()
    expect(screen.getByRole('button', { name: en.states.retry })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.notFound.backToFeed })).toHaveAttribute('href', '/')
    expect(screen.queryByText(/Unexpected Application Error/i)).toBeNull()
  })

  it('a loader that throws shows it too', async () => {
    open('/loader')
    expect(await screen.findByText(en.states.loadError)).toBeInTheDocument()
    await drawn('error')
  })

  it('a first page whose code fails to load shows it', async () => {
    open('/lazy')
    expect(await screen.findByText(en.states.loadError)).toBeInTheDocument()
    await drawn('error')
    expect(screen.queryByRole('status', { name: en.auth.loading })).toBeNull()
  })

  it('is translated in Hebrew', async () => {
    await initI18n('he')
    onlineManager.setOnline(false)
    open('/lazy')
    expect(await screen.findByText(he.states.offline)).toBeInTheDocument()
    expect(screen.getByText(he.states.offlineHint)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: he.states.retry })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: he.notFound.backToFeed })).toBeInTheDocument()
  })

  it('Retry reloads the page', async () => {
    const original = window.location
    const reload = vi.fn()
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, reload } })
    try {
      open('/lazy')
      await userEvent.click(await screen.findByRole('button', { name: en.states.retry }))
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })
})
