import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter, Link } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { OverlayHost } from '@/app/OverlayHost'
import { PostButton } from '@/app/layouts/PostButton'
import { createHttpDataLayer, DataProvider } from '@/data'
import { PATHS, data, server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import { ensureMarketStrings } from '@/i18n/market'
import en from '@/i18n/en.json'
import mk from '@/i18n/market.en.json'
import { ComposerPage } from './ComposerPage'

const original = window.matchMedia
const width = (wide: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: wide, media: query, addEventListener() {}, removeEventListener() {} })) as never
}

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
  await ensureMarketStrings()
  await import('./ComposerDialog')
})
afterAll(() => server.close())
beforeEach(() => {
  localStorage.clear()
  server.use(...sessionHandlers(), http.get(`*${PATHS.models}`, () => data([])))
})
afterEach(() => {
  window.matchMedia = original
  server.resetHandlers()
})

function open(initial: string) {
  const queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <>
            <PostButton />
            <Link to="/compose">go</Link>
            <OverlayHost />
          </>
        ),
      },
      { path: '/compose', element: <ComposerPage /> },
    ],
    { initialEntries: [initial] },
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

describe('on a phone', () => {
  it('shows the composer as a screen with a Close that goes back', async () => {
    width(false)
    const router = open('/')
    await userEvent.click(screen.getByRole('link', { name: 'go' }))
    expect(await screen.findByRole('heading', { level: 1, name: en.composer.title })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.composer.type.text })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: en.common.close }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  it('closes a direct load to the feed in place of the screen, so Back does not return to it', async () => {
    width(false)
    const router = open('/compose')
    await userEvent.click(await screen.findByRole('button', { name: en.common.close }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('preselects ?type=', async () => {
    width(false)
    open('/compose?type=link')
    expect(await screen.findByRole('textbox', { name: en.composer.link.label })).toBeInTheDocument()
  })

  it('/compose?type=image selects Image and shows Add images', async () => {
    width(false)
    open('/compose?type=image')
    expect(await screen.findByRole('button', { name: en.composer.images.add })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.composer.type.image })).toHaveAttribute('aria-pressed', 'true')
  })

  it('/compose?type=code selects Code and shows the code box', async () => {
    width(false)
    open('/compose?type=code')
    expect(await screen.findByRole('textbox', { name: mk.composer.code.label })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: mk.composer.type.code })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('from 640 px', () => {
  it('turns /compose into the dialog over the feed, without a second history entry for the button', async () => {
    width(true)
    const router = open('/compose?type=video')
    const dialog = await screen.findByRole('dialog', { name: en.composer.title })
    expect(router.state.location.pathname).toBe('/')
    expect(router.state.location.search).toBe('?view=compose&type=video')
    expect(dialog).toContainElement(screen.getByRole('textbox', { name: en.composer.video.label }))
    // Focus starts in the caption.
    await waitFor(() => expect(screen.getByRole('combobox', { name: en.composer.caption.optional })).toHaveFocus())
    // The Post button behind the dialog does not push another entry.
    const { key } = router.state.location
    const action = router.state.historyAction
    // The dialog has its own Post (submit) button; the top bar's opens a dialog.
    const topBarPost = screen.getAllByRole('button', { name: en.nav.post, hidden: true }).find((b) => b.getAttribute('aria-haspopup') === 'dialog')!
    await act(async () => topBarPost.click())
    expect(router.state.location.key).toBe(key)
    expect(router.state.historyAction).toBe(action)
    expect(router.state.location.search).toBe('?view=compose&type=video')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })

  it('/?view=compose&type=image opens the dialog on Image', async () => {
    width(true)
    open('/?view=compose&type=image')
    const dialog = await screen.findByRole('dialog', { name: en.composer.title })
    expect(within(dialog).getByRole('button', { name: en.composer.type.image })).toHaveAttribute('aria-pressed', 'true')
    expect(within(dialog).getByRole('button', { name: en.composer.images.add })).toBeInTheDocument()
  })

  it('opens from Post, and Escape closes it and returns focus to the button', async () => {
    width(true)
    const router = open('/')
    const button = screen.getByRole('button', { name: en.nav.post })
    await userEvent.click(button)
    expect(await screen.findByRole('dialog', { name: en.composer.title })).toBeInTheDocument()
    expect(router.state.location.search).toBe('?view=compose')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(button).toHaveFocus()
  })

  it('Escape with the model list open closes only the list; the next Escape closes the dialog', async () => {
    width(true)
    open('/?view=compose&type=prompt')
    await screen.findByRole('dialog', { name: en.composer.title })
    const model = screen.getByRole('combobox', { name: en.composer.prompt.model })
    await userEvent.click(model)
    expect(await screen.findByRole('listbox', { name: en.composer.prompt.modelOptions })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expect(screen.getByRole('dialog', { name: en.composer.title })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
