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
import { handlers, REPO_FIXTURES } from '@/mocks/handlers'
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

const REPO_ROUTE = `*${new URL(DATA_ROUTES.githubRepo('o', 'r'), 'http://localhost').pathname}`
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
  const { unmount } = render(<LiveViewer overlay={{ view: 'live', postId }} onClose={onClose} />, { wrapper })
  return { onClose, unmount, dialog: screen.getByRole('dialog') }
}

/** A request held until `resolve()`. */
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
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
    expect(embedChecks().length).toBeGreaterThan(0)
  })

  it('checks first: while the check is out there is no frame, only the checking state, and the focus stays put', async () => {
    const user = userEvent.setup()
    const gate = deferred()
    server.use(
      http.get(EMBED_ROUTE, async () => {
        await gate.promise
        return data({ embeddable: true, finalUrl: 'https://mdn.github.io/dom-examples/' })
      }),
    )
    const { dialog } = open('mdn')
    expect(await within(dialog).findByRole('status', { name: en.live.checking })).toBeInTheDocument()
    expect(frame(dialog)).toBeNull()
    const close = within(dialog).getByRole('button', { name: en.common.close })
    await user.click(close)
    close.focus()
    gate.resolve()
    await waitFor(() => expect(frame(dialog)).not.toBeNull())
    // One toolbar for every state: the button that had the focus is the same element.
    expect(within(dialog).getByRole('button', { name: en.common.close })).toBe(close)
    expect(close).toHaveFocus()
  })

  it('shows the checking state, not "no live app", while GitHub is still asked for the live site', async () => {
    const gate = deferred()
    server.use(
      http.get(REPO_ROUTE, async () => {
        await gate.promise
        return data(REPO_FIXTURES.get('mdn/dom-examples')!.repo)
      }),
    )
    const { dialog } = open('mdn')
    expect(await within(dialog).findByRole('status', { name: en.live.checking })).toBeInTheDocument()
    expect(within(dialog).queryByText(en.live.noLive)).not.toBeInTheDocument()
    gate.resolve()
    await waitFor(() => expect(frame(dialog)).not.toBeNull())
    expect(within(dialog).queryByText(en.live.noLive)).not.toBeInTheDocument()
  })

  it('keeps a loaded frame through a short offline flap', async () => {
    const { dialog } = open('mdn')
    await waitFor(() => expect(frame(dialog)).not.toBeNull())
    const loaded = frame(dialog)!
    act(() => onlineManager.setOnline(false))
    await act(async () => {})
    expect(frame(dialog)).toBe(loaded)
    expect(within(dialog).queryByText(en.states.offline)).not.toBeInTheDocument()
    act(() => onlineManager.setOnline(true))
    expect(frame(dialog)).toBe(loaded)
  })

  it('an http address that stays http gets the fallback, never a frame the browser would refuse', async () => {
    POSTS.plainHttp = repoPost('plainHttp', 'octocat', 'Hello-World', { liveUrl: 'http://plain.example/', liveUrlSource: 'author' })
    server.use(http.get(EMBED_ROUTE, () => data({ embeddable: true, finalUrl: 'http://plain.example/' })))
    const { dialog } = open('plainHttp')
    expect(await within(dialog).findByText(en.live.blocked)).toBeInTheDocument()
    expect(frame(dialog)).toBeNull()
    expect(within(dialog).getByRole('link', { name: en.live.openInNewTab })).toHaveAttribute('href', 'http://plain.example/')
    delete POSTS.plainHttp
  })

  it('an http address that redirects to https is framed at the https address', async () => {
    POSTS.plainHttp = repoPost('plainHttp', 'octocat', 'Hello-World', { liveUrl: 'http://plain.example/', liveUrlSource: 'author' })
    server.use(http.get(EMBED_ROUTE, () => data({ embeddable: true, finalUrl: 'https://plain.example/app/' })))
    const { dialog } = open('plainHttp')
    await waitFor(() => expect(frame(dialog)).not.toBeNull())
    expect(frame(dialog)).toHaveAttribute('src', 'https://plain.example/app/')
    delete POSTS.plainHttp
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

  it('a repo with no live site says so and asks the embed check nothing', async () => {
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

    describe('with the browser\'s own full screen', () => {
      const setNative = (element: Element | null) => Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element })
      afterEach(() => {
        delete (document as { fullscreenElement?: unknown }).fullscreenElement
        delete (document as { exitFullscreen?: unknown }).exitFullscreen
      })
      const mockNative = () => {
        const exitFullscreen = vi.fn().mockResolvedValue(undefined)
        ;(document as { exitFullscreen?: unknown }).exitFullscreen = exitFullscreen
        const requestFullscreen = vi.fn(function (this: HTMLElement) {
          setNative(this)
          return Promise.resolve()
        })
        ;(HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen = requestFullscreen
        return { exitFullscreen, requestFullscreen }
      }

      it('leaves the viewport mode when the browser leaves full screen (Esc)', async () => {
        const user = userEvent.setup()
        mockNative()
        const { dialog } = open('mdn')
        await waitFor(() => expect(frame(dialog)).not.toBeNull())
        await user.click(within(dialog).getByRole('button', { name: en.live.fullScreen }))
        await act(async () => {})
        expect(dialog).toHaveAttribute('data-mode', 'full')
        setNative(null)
        act(() => void document.dispatchEvent(new Event('fullscreenchange')))
        expect(dialog).toHaveAttribute('data-mode', 'window')
      })

      it('Exit calls document.exitFullscreen after a native entry', async () => {
        const user = userEvent.setup()
        const { exitFullscreen } = mockNative()
        const { dialog } = open('mdn')
        await waitFor(() => expect(frame(dialog)).not.toBeNull())
        await user.click(within(dialog).getByRole('button', { name: en.live.fullScreen }))
        await act(async () => {})
        await user.click(within(dialog).getByRole('button', { name: en.live.exitFullScreen }))
        expect(exitFullscreen).toHaveBeenCalledOnce()
        expect(dialog).toHaveAttribute('data-mode', 'window')
      })

      it('closing the viewer in native full screen exits it', async () => {
        const user = userEvent.setup()
        const { exitFullscreen } = mockNative()
        const { dialog, unmount } = open('mdn')
        await waitFor(() => expect(frame(dialog)).not.toBeNull())
        await user.click(within(dialog).getByRole('button', { name: en.live.fullScreen }))
        await act(async () => {})
        unmount()
        expect(exitFullscreen).toHaveBeenCalledOnce()
      })

      it('Exit before the browser answers still leaves full screen once it does', async () => {
        const user = userEvent.setup()
        const { exitFullscreen } = mockNative()
        let answer!: () => void
        ;(HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen = vi.fn(function (this: HTMLElement) {
          return new Promise<void>((resolve) => {
            answer = () => {
              setNative(this)
              resolve()
            }
          })
        })
        const { dialog } = open('mdn')
        await waitFor(() => expect(frame(dialog)).not.toBeNull())
        await user.click(within(dialog).getByRole('button', { name: en.live.fullScreen }))
        await user.click(within(dialog).getByRole('button', { name: en.live.exitFullScreen }))
        expect(exitFullscreen).not.toHaveBeenCalled()
        await act(async () => answer())
        expect(exitFullscreen).toHaveBeenCalledOnce()
        expect(dialog).toHaveAttribute('data-mode', 'window')
      })
    })
  })
})
