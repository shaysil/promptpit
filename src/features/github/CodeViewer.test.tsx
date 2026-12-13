// The code viewer (PLAN M6.6, SPEC §6.5.4; Review focus 4): the repo of a post, read through the GitHub routes (the
// browser mocks' fixtures here). README first, the file tree, highlighted files, and the degraded states.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, delay, ws, type JsonBodyType } from 'msw'
import { http } from 'msw/http'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_ROUTES } from '@shared/data-api.ts'
import type { Post } from '@shared/domain/types.ts'
import { DataProvider } from '@/data'
import { data, PATHS, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { initI18n } from '@/i18n'
import { handlers } from '@/mocks/handlers'
import { CodeViewer } from './CodeViewer'

const repoPost = (id: string, owner: string, name: string): Post =>
  post(id, { type: 'link', url: `https://github.com/${owner}/${name}`, repo: { owner, name, url: `https://github.com/${owner}/${name}` } } as Partial<Post>)

const POSTS: Record<string, Post> = {
  vite: repoPost('vite', 'vitejs', 'vite'),
  mdn: repoPost('mdn', 'mdn', 'dom-examples'),
  next: repoPost('next', 'vercel', 'next.js'),
  empty: repoPost('empty', 'fixture', 'empty'),
  busy: repoPost('busy', 'fixture', 'rate-limited'),
  gone: repoPost('gone', 'fixture', 'missing'),
  plain: post('plain'),
}

const pathOf = (built: string) => `*${new URL(built, 'http://localhost').pathname}`
const FILE_ROUTE = pathOf(DATA_ROUTES.githubFile('o', 'r', 'ref', 'p'))
const TREE_ROUTE = pathOf(DATA_ROUTES.githubTree('o', 'r', 'ref'))

let queryClient: QueryClient
let seen: Seen[]
const originalMatchMedia = window.matchMedia

/** From 640 px the viewer is a dialog with the tree beside the content; below, full screen with the tree in a drawer. */
function setWide(wide: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: wide && query.includes('min-width: 640px'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
}

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  setWide(true)
  queryClient = new QueryClient()
  server.use(
    ws.link('*/api/ws').addEventListener('connection', () => {}),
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
  render(<CodeViewer overlay={{ view: 'code', postId }} onClose={onClose} />, { wrapper })
  return { onClose, dialog: screen.getByRole('dialog') }
}

const files = () => screen.getByRole('navigation', { name: en.code.files })
/** The tree, once it has loaded. */
const tree = () => screen.findByRole('navigation', { name: en.code.files })

describe('CodeViewer', () => {
  it('opens on the README, with the repo name, branch and stars in the header', async () => {
    const { dialog } = open('mdn')
    const readme = await waitFor(() => {
      const el = dialog.querySelector('[data-slot="readme"]')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    expect(within(readme).getByRole('heading', { name: 'dom-examples' })).toBeInTheDocument()
    // The dialog's title and the README's own h1.
    expect(within(dialog).getAllByRole('heading', { name: 'dom-examples' })).toHaveLength(2)
    expect(within(dialog).getByText('mdn/dom-examples')).toHaveAttribute('dir', 'ltr')
    expect(within(dialog).getByText('Branch main')).toBeInTheDocument()
    expect(within(dialog).getByText('4,055 stars')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: en.repo.openOnGitHub })).toHaveAttribute('href', 'https://github.com/mdn/dom-examples')
    // Folders first, then files.
    const names = within(await tree()).getAllByRole('button').map((b) => b.textContent)
    expect(names.slice(0, 4)).toEqual(['.github', 'abort-api', 'audiocontext-setsinkid', '.editorconfig'])
  })

  it('sanitizes the README again: links open in a new tab, an in-page link goes to its user-content- heading', async () => {
    const { dialog } = open('mdn')
    const external = await within(dialog).findByRole('link', { name: 'WebGL API' })
    expect(external).toHaveAttribute('target', '_blank')
    expect(external).toHaveAttribute('rel', 'noopener noreferrer')
    const permalink = within(dialog).getByRole('link', { name: 'Permalink: dom-examples' })
    expect(permalink).toHaveAttribute('href', '#user-content-dom-examples')
    expect(permalink).not.toHaveAttribute('target')
  })

  it('removes script, styles and forms from the README even when the server let them through', async () => {
    server.use(
      http.get(pathOf(DATA_ROUTES.githubReadme('o', 'r')), () =>
        data({
          html:
            '<p style="position:fixed;inset:0">Hi<img src="x" onerror="alert(1)"></p><script>alert(2)</script><a href="javascript:alert(3)">x</a>' +
            '<style>body{display:none}</style><form action="https://x.test"><input name="q"><textarea></textarea><select></select><button>Go</button></form>',
        }),
      ),
    )
    const { dialog } = open('mdn')
    await within(dialog).findByText('Hi')
    const readme = dialog.querySelector('[data-slot="readme"]')!
    expect(readme.innerHTML).not.toMatch(/onerror|<script|javascript:|<style|style=|<form|<input|<textarea|<select|<button/)
  })

  it('shows a file with Shiki colours and line numbers when it is clicked', async () => {
    const user = userEvent.setup()
    const { dialog } = open('vite')
    await user.click(await within(await tree()).findByRole('button', { name: 'oxlint.config.ts' }))
    const code = await waitFor(
      () => {
        const el = dialog.querySelector('[data-slot="code"][data-highlighted]')
        expect(el).not.toBeNull()
        return el as HTMLElement
      },
      { timeout: 10_000 },
    )
    expect(code).toHaveAttribute('dir', 'ltr')
    expect(code.querySelector('pre.shiki')).toHaveAttribute('tabindex', '0')
    // A region named by the path, so a keyboard and a screen reader can find and scroll it.
    expect(within(dialog).getByRole('region', { name: 'oxlint.config.ts' })).toBe(code)
    expect(code.querySelectorAll('.line')).toHaveLength(1)
    expect(code).toHaveTextContent('// oxlint.config.ts: mock content')
    expect(within(files()).getByRole('button', { name: 'oxlint.config.ts' })).toHaveAttribute('aria-current', 'true')
    // README brings the README back.
    await user.click(within(dialog).getByRole('button', { name: en.code.readme }))
    await waitFor(() => expect(dialog.querySelector('[data-slot="readme"]')).not.toBeNull())
    expect(dialog.querySelector('[data-slot="code"]')).toBeNull()
  })

  it('renders a Markdown file, with View source showing the text', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(FILE_ROUTE, () =>
        data({ path: 'CONTRIBUTING.md', size: 30, kind: 'text', content: '# Contributing\n\nBe kind.\n', rawUrl: 'https://raw.githubusercontent.com/vitejs/vite/main/CONTRIBUTING.md' }),
      ),
    )
    const { dialog } = open('vite')
    await user.click(await within(await tree()).findByRole('button', { name: 'CONTRIBUTING.md' }))
    expect(await within(dialog).findByRole('heading', { name: 'Contributing' })).toBeInTheDocument()
    const toggle = within(dialog).getByRole('button', { name: en.code.viewSource })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(within(dialog).queryByRole('heading', { name: 'Contributing' })).not.toBeInTheDocument()
    expect(dialog.querySelector('[data-slot="code"]')).toHaveTextContent('# Contributing')
  })

  it('shows an image from its raw URL', async () => {
    const user = userEvent.setup()
    server.use(http.get(FILE_ROUTE, () => data({ path: 'LICENSE', size: 9, kind: 'image', rawUrl: 'https://raw.githubusercontent.com/vitejs/vite/main/logo.png' })))
    const { dialog } = open('vite')
    await user.click(await within(await tree()).findByRole('button', { name: 'LICENSE' }))
    expect(await within(dialog).findByRole('img', { name: 'LICENSE' })).toHaveAttribute('src', 'https://raw.githubusercontent.com/vitejs/vite/main/logo.png')
  })

  it.each(['too_large', 'binary'] as const)('says a %s file is too large to preview, with Open on GitHub', async (kind) => {
    const user = userEvent.setup()
    server.use(http.get(FILE_ROUTE, () => data({ path: 'LICENSE', size: 2_000_000, kind, rawUrl: 'https://raw.githubusercontent.com/vitejs/vite/main/LICENSE' })))
    const { dialog } = open('vite')
    await user.click(await within(await tree()).findByRole('button', { name: 'LICENSE' }))
    expect(await within(dialog).findByText(en.code.tooLarge)).toBeInTheDocument()
    const links = within(dialog).getAllByRole('link', { name: en.repo.openOnGitHub })
    expect(links.at(-1)).toHaveAttribute('href', 'https://github.com/vitejs/vite/blob/main/LICENSE')
  })

  it('says the fixture/empty repo is empty, with no tree', async () => {
    const { dialog } = open('empty')
    expect(await within(dialog).findByText(en.code.empty)).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: en.code.files })).not.toBeInTheDocument()
  })

  it('says GitHub is busy for a rate-limited repo, with Open on GitHub', async () => {
    const { dialog } = open('busy')
    expect(await within(dialog).findByText(en.repo.rateLimited)).toBeInTheDocument()
    expect(within(dialog).getAllByRole('link', { name: en.repo.openOnGitHub }).at(-1)).toHaveAttribute('href', 'https://github.com/fixture/rate-limited')
  })

  it('says a missing repo is unavailable', async () => {
    const { dialog } = open('gone')
    expect(await within(dialog).findByText(en.repo.unavailable)).toBeInTheDocument()
  })

  it('says a repo with files but no README has none, and the tree still works', async () => {
    const user = userEvent.setup()
    server.use(http.get(pathOf(DATA_ROUTES.githubReadme('o', 'r')), () => data({ html: null })))
    const { dialog } = open('vite')
    expect(await within(dialog).findByText(en.code.noReadme)).toBeInTheDocument()
    await user.click(await within(await tree()).findByRole('button', { name: 'LICENSE' }))
    // The plain lines are swapped for the coloured ones, so the region is read, not a node inside it.
    const region = await within(dialog).findByRole('region', { name: 'LICENSE' })
    expect(region).toHaveTextContent('LICENSE: mock content')
  })

  it('numbers plain lines in a focusable block before the colours arrive', async () => {
    const user = userEvent.setup()
    const { dialog } = open('vite')
    await user.click(await within(await tree()).findByRole('button', { name: 'LICENSE' }))
    const region = await within(dialog).findByRole('region', { name: 'LICENSE' })
    expect(region).toHaveAttribute('dir', 'ltr')
    expect(region.querySelector('pre')).toHaveAttribute('tabindex', '0')
  })

  it('says a post without a repo has nothing to show', async () => {
    const { dialog } = open('plain')
    expect(await within(dialog).findByText(en.code.noRepo)).toBeInTheDocument()
  })

  it('offers Retry when a file read fails, not an endless spinner', async () => {
    const user = userEvent.setup()
    server.use(http.get(FILE_ROUTE, () => HttpResponse.json({ error: { code: 'server_error', message: 'x' } }, { status: 500 })))
    const { dialog } = open('vite')
    await user.click(await within(await tree()).findByRole('button', { name: 'LICENSE' }))
    expect(await within(dialog).findByRole('button', { name: en.states.retry }, { timeout: 8000 })).toBeInTheDocument()
  })

  it('reads a folder of a truncated tree only when it is opened', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(TREE_ROUTE, ({ request }) => {
        const path = new URL(request.url).searchParams.get('path')
        if (path !== '.cargo') return undefined
        return data({ ref: 'canary', sha: 'x', truncated: false, entries: [{ path: '.cargo/config.toml', type: 'blob', size: 10 }] })
      }),
    )
    open('next')
    const folder = await within(await tree()).findByRole('button', { name: '.cargo' })
    const treeReads = () => seen.filter((s) => s.path.includes(new URL(DATA_ROUTES.githubTree('o', 'r', 'ref'), 'http://x').pathname))
    expect(treeReads().every((s) => !s.path.includes('path='))).toBe(true)
    await user.click(folder)
    expect(folder).toHaveAttribute('aria-expanded', 'true')
    expect(await within(await tree()).findByRole('button', { name: 'config.toml' })).toBeInTheDocument()
    expect(treeReads().some((s) => s.path.includes('path=.cargo'))).toBe(true)
  })

  it('expands and collapses a folder of a full tree without asking GitHub again', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(TREE_ROUTE, () =>
        data({
          ref: 'main',
          sha: 'x',
          truncated: false,
          entries: [
            { path: 'src', type: 'tree' },
            { path: 'src/App.tsx', type: 'blob', size: 5 },
            { path: 'README.md', type: 'blob', size: 5 },
          ],
        }),
      ),
    )
    open('vite')
    const folder = await within(await tree()).findByRole('button', { name: 'src' })
    expect(folder).toHaveAttribute('aria-expanded', 'false')
    expect(within(files()).queryByRole('button', { name: 'App.tsx' })).not.toBeInTheDocument()
    await user.click(folder)
    expect(within(files()).getByRole('button', { name: 'App.tsx' })).toBeInTheDocument()
    await user.click(folder)
    expect(within(files()).queryByRole('button', { name: 'App.tsx' })).not.toBeInTheDocument()
    expect(seen.filter((s) => s.path.includes('path='))).toHaveLength(0)
  })

  // The post never answers, so the dialog stays in its loading state: a click cannot meet the swap to the loaded viewer
  // half way (the live socket, RC.11, shifts the timing of that swap).
  it('closes with the close button while loading', async () => {
    server.use(http.get(`*${PATHS.post}`, () => delay('infinite')))
    const user = userEvent.setup()
    const { onClose, dialog } = open('mdn')
    await user.click(within(dialog).getByRole('button', { name: en.common.close }))
    expect(onClose).toHaveBeenCalled()
  })

  it('closes with the close button once loaded', async () => {
    const user = userEvent.setup()
    const { onClose, dialog } = open('mdn')
    await tree()
    await user.click(within(dialog).getByRole('button', { name: en.common.close }))
    expect(onClose).toHaveBeenCalled()
  })

  describe('on a phone', () => {
    it('is full screen, with the tree in a drawer that closes when a file is chosen', async () => {
      setWide(false)
      const user = userEvent.setup()
      const { dialog } = open('vite')
      expect(await within(dialog).findByRole('heading', { name: 'vite' })).toBeInTheDocument()
      expect(screen.queryByRole('navigation', { name: en.code.files })).not.toBeInTheDocument()
      await user.click(within(dialog).getByRole('button', { name: en.code.showFiles }))
      await user.click(await within(await tree()).findByRole('button', { name: 'LICENSE' }))
      await waitFor(() => expect(screen.queryByRole('navigation', { name: en.code.files })).not.toBeInTheDocument())
      expect(await within(dialog).findByRole('region', { name: 'LICENSE' })).toHaveTextContent('LICENSE: mock content')
    })
  })

  describe('in Hebrew', () => {
    it('keeps the repo name and file names LTR', async () => {
      await initI18n('he')
      const { dialog } = open('vite')
      expect(await within(dialog).findByText('vitejs/vite')).toHaveAttribute('dir', 'ltr')
      expect(within(dialog).getByRole('link', { name: he.repo.openOnGitHub })).toBeInTheDocument()
      const hebrewTree = await screen.findByRole('navigation', { name: he.code.files })
      const name = await within(hebrewTree).findByText('oxlint.config.ts')
      expect(name).toHaveAttribute('dir', 'ltr')
    })
  })
})
