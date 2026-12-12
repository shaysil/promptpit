// The live-app viewer (PLAN M6.7, SPEC §6.5.5): the live site of a post's repo, after the embed check (the browser
// mocks' fixtures here). An embeddable site is framed with the exact sandbox; a site that forbids framing, or that the
// server refuses (400 `blocked_url`), gets the message and Open in new tab; the toolbar reloads, goes full screen and closes.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, HttpResponse, type JsonBodyType } from 'msw'
import { http } from 'msw/http'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_ROUTES } from '@shared/data-api.ts'
import type { Post, RepoRef } from '@shared/domain/types.ts'
import { DataProvider } from '@/data'
import { data, PATHS, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import en from '@/i18n/en.json'
import { initI18n } from '@/i18n'
import { handlers } from '@/mocks/handlers'
import { LiveViewer } from './LiveViewer'

const repoPost = (id: string, owner: string, name: string, extra: Partial<RepoRef> = {}): Post =>
  post(id, {
    type: 'link',
    url: `https://github.com/${owner}/${name}`,
    repo: { owner, name, url: `https://github.com/${owner}/${name}`, ...extra },
  } as Partial<Post>)

const POSTS: Record<string, Post> = {
  mdn: repoPost('mdn', 'mdn', 'dom-examples'),
  next: repoPost('next', 'vercel', 'next.js'),
  // No live site on GitHub, an address the author typed that the check cannot reach.
  mine: repoPost('mine', 'octocat', 'Hello-World', { liveUrl: 'https://mine.example/', liveUrlSource: 'author' }),
  none: repoPost('none', 'octocat', 'Hello-World'),
  plain: post('plain'),
}

const EMBED_ROUTE = `*${new URL(DATA_ROUTES.embedCheck('https://x.test/'), 'http://localhost').pathname}`

let queryClient: QueryClient
let seen: Seen[]
const originalMatchMedia = window.matchMedia

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  server.use(
    ...sessionHandlers(),
    ...handlers,
    http.get(`*${PATHS.post}`, ({ params }) => {
      const found = POSTS[String(params.id)]
      return found ? data({ ...found, latestLiker: {} } as unknown as JsonBodyType) : HttpResponse.json({ error: { code: 'not_found', message: 'x' } }, { status: 404 })
    }),
  )
  seen = record()
})
afterEach(async () => {
  window.matchMedia = originalMatchMedia
  onlineManager.setOnline(true)
  delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen
  queryClient.clear()
  server.resetHandlers()
  server.events.removeAllListeners()
  await initI18n('en')
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <DataProvider>
      <ThemeProvider>{children}</ThemeProvider>
    </DataProvider>
  </QueryClientProvider>
)

function open(postId: string, onClose = vi.fn()) {
  render(<LiveViewer overlay={{ view: 'live', postId }} onClose={onClose} />, { wrapper })
  return { onClose, dialog: screen.getByRole('dialog') }
}

const embedChecks = () => seen.filter((s) => s.path.includes('/embed-check'))
const frame = (dialog: HTMLElement) => dialog.querySelector('iframe')

describe('LiveViewer', () => {
  it('frames an embeddable site with the exact sandbox, referrer policy, lazy loading and a title', async () => {
    const { dialog } = open('mdn')
    await waitFor(() => expect(frame(dialog)).not.toBeNull())
    const iframe = frame(dialog)!
    expect(iframe).toHaveAttribute('src', 'https://mdn.github.io/dom-examples/')
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals')
    expect(iframe).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    expect(iframe).toHaveAttribute('loading', 'lazy')
    expect(iframe).toHaveAttribute('title', 'Live app: dom-examples')
    // The embed check ran first.
    expect(embedChecks().length).toBeGreaterThan(0)
  })

  it('shows the URL (LTR) and the toolbar: Reload, Open in new tab, Full screen and Close', async () => {
    const { dialog } = open('mdn')
    await waitFor(() => expect(frame(dialog)).not.toBeNull())
    expect(within(dialog).getByText('https://mdn.github.io/dom-examples/')).toHaveAttribute('dir', 'ltr')
    expect(within(dialog).getByRole('heading', { name: 'dom-examples' })).toBeInTheDocument()
    const newTab = within(dialog).getByRole('link', { name: en.live.openInNewTab })
    expect(newTab).toHaveAttribute('href', 'https://mdn.github.io/dom-examples/')
    expect(newTab).toHaveAttribute('target', '_blank')
    expect(newTab).toHaveAttribute('rel', 'noopener noreferrer')
    expect(within(dialog).getByRole('button', { name: en.live.reload })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: en.live.fullScreen })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: en.common.close })).toBeInTheDocument()
  })

  it('Reload remounts the frame', async () => {
    const user = userEvent.setup()
    const { dialog } = open('mdn')
    await waitFor(() => expect(frame(dialog)).not.toBeNull())
    const before = frame(dialog)!
    await user.click(within(dialog).getByRole('button', { name: en.live.reload }))
    const after = frame(dialog)!
    expect(after).not.toBe(before)
    expect(before.isConnected).toBe(false)
    expect(after).toHaveAttribute('src', 'https://mdn.github.io/dom-examples/')
  })

  it('Close asks the overlay to close', async () => {
    const user = userEvent.setup()
    const { dialog, onClose } = open('mdn')
    await user.click(within(dialog).getByRole('button', { name: en.common.close }))
    expect(onClose).toHaveBeenCalled()
  })

  it('a site that forbids framing shows the message and Open in new tab, and no frame', async () => {
    const { dialog } = open('next')
    expect(await within(dialog).findByText(en.live.blocked)).toBeInTheDocument()
    expect(frame(dialog)).toBeNull()
    // One link, in the body, to the same address.
    const links = within(dialog).getAllByRole('link', { name: en.live.openInNewTab })
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', 'https://nextjs.org')
    expect(within(dialog).queryByRole('button', { name: en.live.reload })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: en.live.fullScreen })).not.toBeInTheDocument()
  })

  it('maps a 400 blocked_url of the embed check to the same fallback, not an error', async () => {
    server.use(http.get(EMBED_ROUTE, () => HttpResponse.json({ error: { code: 'blocked_url', message: 'This address is not allowed' } }, { status: 400 })))
    const { dialog } = open('mdn')
    expect(await within(dialog).findByText(en.live.blocked)).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: en.live.openInNewTab })).toHaveAttribute('href', 'https://mdn.github.io/dom-examples/')
    expect(within(dialog).queryByText(en.states.loadError)).not.toBeInTheDocument()
    expect(frame(dialog)).toBeNull()
  })

  it('a site the check cannot reach says so and still offers Open in new tab', async () => {
    const { dialog } = open('mine')
    expect(await within(dialog).findByText(en.live.unreachable)).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: en.live.openInNewTab })).toHaveAttribute('href', 'https://mine.example/')
    expect(frame(dialog)).toBeNull()
  })

  it('a check that fails shows Retry, with Open in new tab still in the toolbar', async () => {
    const user = userEvent.setup()
    server.use(http.get(EMBED_ROUTE, () => HttpResponse.json({ error: { code: 'internal', message: 'x' } }, { status: 500 })))
    const { dialog } = open('mdn')
    expect(await within(dialog).findByText(en.states.loadError, undefined, { timeout: 4000 })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: en.live.openInNewTab })).toBeInTheDocument()
    server.use(http.get(EMBED_ROUTE, () => HttpResponse.json({ data: { embeddable: true, finalUrl: 'https://mdn.github.io/dom-examples/' } })))
    await user.click(within(dialog).getByRole('button', { name: en.states.retry }))
    await waitFor(() => expect(frame(dialog)).not.toBeNull())
  })

  it('offline shows the offline notice and no frame, with Close still in the toolbar', async () => {
    // The check is still out when the connection goes. (The post itself is app data: offline it is not read.)
    server.use(http.get(EMBED_ROUTE, () => delay('infinite')))
    const { dialog } = open('mdn')
    expect(await within(dialog).findByText('https://mdn.github.io/dom-examples/')).toBeInTheDocument()
    act(() => onlineManager.setOnline(false))
    expect(await within(dialog).findByText(en.states.offline)).toBeInTheDocument()
    expect(frame(dialog)).toBeNull()
    expect(within(dialog).getByRole('button', { name: en.common.close })).toBeInTheDocument()
  })

  it('a repo with no live site, and a post with no repo, say so', async () => {
    const first = open('none')
    expect(await within(first.dialog).findByText(en.live.noLive)).toBeInTheDocument()
    expect(frame(first.dialog)).toBeNull()
    expect(embedChecks()).toEqual([])
  })

  it('a post with no repo says so', async () => {
    const { dialog } = open('plain')
    expect(await within(dialog).findByText(en.live.noLive)).toBeInTheDocument()
  })

  describe('Full screen', () => {
    it('toggles the viewport mode and calls requestFullscreen when it is defined', async () => {
      const user = userEvent.setup()
      const requestFullscreen = vi.fn().mockResolvedValue(undefined)
      ;(HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen = requestFullscreen
      const { dialog } = open('mdn')
      await waitFor(() => expect(frame(dialog)).not.toBeNull())
      expect(dialog).toHaveAttribute('data-mode', 'window')

      await user.click(within(dialog).getByRole('button', { name: en.live.fullScreen }))
      expect(dialog).toHaveAttribute('data-mode', 'full')
      expect(requestFullscreen).toHaveBeenCalledOnce()
      const exit = within(dialog).getByRole('button', { name: en.live.exitFullScreen })
      expect(exit).toHaveAttribute('aria-pressed', 'true')

      await user.click(exit)
      expect(dialog).toHaveAttribute('data-mode', 'window')
    })

    it('still toggles when the API is missing', async () => {
      const user = userEvent.setup()
      const { dialog } = open('mdn')
      await waitFor(() => expect(frame(dialog)).not.toBeNull())
      expect(HTMLElement.prototype.requestFullscreen).toBeUndefined()
      await user.click(within(dialog).getByRole('button', { name: en.live.fullScreen }))
      expect(dialog).toHaveAttribute('data-mode', 'full')
    })

    it('ignores a rejection of requestFullscreen and stays in the viewport mode', async () => {
      const user = userEvent.setup()
      const requestFullscreen = vi.fn().mockRejectedValue(new TypeError('denied'))
      ;(HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen = requestFullscreen
      const { dialog } = open('mdn')
      await waitFor(() => expect(frame(dialog)).not.toBeNull())
      await user.click(within(dialog).getByRole('button', { name: en.live.fullScreen }))
      await act(async () => {})
      expect(requestFullscreen).toHaveBeenCalledOnce()
      expect(dialog).toHaveAttribute('data-mode', 'full')
    })
  })
})
