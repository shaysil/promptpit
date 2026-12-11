// The live project card (PLAN M6.5, SPEC §6.5.2, §6.5.3; Review focus 4): it reads the repo through the GitHub route
// (the browser mocks' fixtures here) and refreshes a stale stored snapshot.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_ROUTES } from '@shared/data-api.ts'
import type { RepoRef } from '@shared/domain/types.ts'
import { DataProvider } from '@/data'
import { empty, record, server, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import { handlers } from '@/mocks/handlers'
import { RepoAttachment } from './RepoAttachment'
import { RepoCard } from './RepoCard'

const ref = (owner: string, name: string): RepoRef => ({ owner, name, url: `https://github.com/${owner}/${name}` })
const MDN = ref('mdn', 'dom-examples')
const PAGES = 'https://mdn.github.io/dom-examples/'
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
const snapshot = (fetchedAt: string) => ({ description: 'Stored description', stars: 3, pushedAt: '2026-01-01T00:00:00Z', defaultBranch: 'main', fetchedAt })

let queryClient: QueryClient
let seen: Seen[]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  server.use(...handlers, ...['p1', 'p2'].map((id) => http.put(`*${DATA_ROUTES.postRepo(id)}`, empty)))
  seen = record()
})
afterEach(async () => {
  queryClient.clear()
  server.resetHandlers()
  server.events.removeAllListeners()
  await initI18n('en')
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <DataProvider>{children}</DataProvider>
  </QueryClientProvider>
)
function card(repo: RepoRef, props: { postId?: string; onOpenLive?: (url: string) => void } = {}) {
  return render(<RepoCard mode="live" repo={repo} onViewCode={() => {}} onOpenLive={props.onOpenLive ?? (() => {})} postId={props.postId} />, {
    wrapper,
  })
}
const puts = () => seen.filter((s) => s.method === 'PUT')

describe('RepoCard live mode', () => {
  it('shows a skeleton, then the repo from GitHub with its live site', async () => {
    const onOpenLive = vi.fn()
    card(MDN, { onOpenLive })
    expect(screen.getByRole('status')).toHaveTextContent('Loading the preview')
    expect(await screen.findByText('Code examples that accompany various MDN DOM and Web API documentation pages')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText('JavaScript')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open live app' }))
    expect(onOpenLive).toHaveBeenCalledWith(PAGES)
  })

  it('renders a stored snapshot at once while GitHub is asked, with no skeleton', async () => {
    card({ ...MDN, snapshot: snapshot(minutesAgo(1)) })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText('Stored description')).toBeInTheDocument()
    expect(await screen.findByText(/Code examples that accompany/)).toBeInTheDocument()
  })

  it('offers only View code for a repo with no live site', async () => {
    card(ref('octocat', 'Hello-World'))
    expect(await screen.findByText('My first repository on GitHub!')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View code' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open live app' })).not.toBeInTheDocument()
  })

  it('keeps an author live site when GitHub finds none', async () => {
    const onOpenLive = vi.fn()
    card({ ...ref('octocat', 'Hello-World'), liveUrl: 'https://mine.example/', liveUrlSource: 'author' }, { onOpenLive })
    await screen.findByText('My first repository on GitHub!')
    fireEvent.click(screen.getByRole('button', { name: 'Open live app' }))
    expect(onOpenLive).toHaveBeenCalledWith('https://mine.example/')
  })

  it('rate-limited with no stored snapshot: the busy message and an Open on GitHub link', async () => {
    card(ref('fixture', 'rate-limited'))
    expect(await screen.findByText('GitHub previews are busy right now. Try again in a few minutes.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open on GitHub' })).toHaveAttribute('href', 'https://github.com/fixture/rate-limited')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('rate-limited over a stored snapshot: the stored card stays, with the busy line (I3)', async () => {
    card({ ...ref('fixture', 'rate-limited'), snapshot: snapshot(minutesAgo(1)) })
    expect(await screen.findByText('GitHub previews are busy right now. Try again in a few minutes.')).toHaveAttribute('data-slot', 'repo-note')
    expect(screen.getByText('Stored description')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View code' })).toBeInTheDocument()
  })

  it('a network failure over a stored snapshot keeps it, with "Preview unavailable" as a line (I3)', async () => {
    server.use(http.get(`*${new URL(DATA_ROUTES.githubRepo('o', 'r'), 'http://x').pathname}`, () => HttpResponse.error()))
    card({ ...MDN, snapshot: snapshot(minutesAgo(1)) })
    expect(await screen.findByText('Preview unavailable', {}, { timeout: 4000 })).toHaveAttribute('data-slot', 'repo-note')
    expect(screen.getByText('Stored description')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View code' })).toBeInTheDocument()
  })

  it('a repo GitHub says is gone is "Preview unavailable" even over a stored snapshot', async () => {
    card({ ...ref('fixture', 'missing'), snapshot: snapshot(minutesAgo(1)) })
    expect(await screen.findByText('Preview unavailable')).not.toHaveAttribute('data-slot', 'repo-note')
    expect(screen.queryByText('Stored description')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open on GitHub' })).toBeInTheDocument()
  })

  describe('offline (I3)', () => {
    afterEach(() => onlineManager.setOnline(true))

    it('keeps a stored snapshot, with the offline line, and asks nothing', async () => {
      onlineManager.setOnline(false)
      card({ ...MDN, snapshot: snapshot(minutesAgo(30)) }, { postId: 'p1' })
      expect(await screen.findByText("You're offline")).toHaveAttribute('data-slot', 'repo-note')
      expect(screen.getByText('Stored description')).toBeInTheDocument()
      expect(seen).toEqual([])
    })

    it('with no stored snapshot shows the repo name, Open on GitHub and the offline text', async () => {
      onlineManager.setOnline(false)
      card(MDN)
      expect(await screen.findByText("You're offline")).toBeInTheDocument()
      expect(screen.getByText('mdn/dom-examples')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Open on GitHub' })).toHaveAttribute('href', MDN.url)
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })
  })

  it('missing: "Preview unavailable", the repo name and an Open on GitHub link', async () => {
    card(ref('fixture', 'missing'))
    expect(await screen.findByText('Preview unavailable')).toBeInTheDocument()
    expect(screen.getByText('fixture/missing')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open on GitHub' })).toHaveAttribute('href', 'https://github.com/fixture/missing')
  })

  it('says it is busy in Hebrew too', async () => {
    await initI18n('he')
    card(ref('fixture', 'rate-limited'))
    expect(await screen.findByText('התצוגות המקדימות מ-GitHub עמוסות כרגע. כדאי לנסות שוב בעוד כמה דקות.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'לפתיחה ב-GitHub' })).toBeInTheDocument()
  })
})

describe('the refresh of a stored repo (SPEC §6.5.2)', () => {
  it('fresh data refreshes a snapshot older than 10 minutes once, sending only the reference', async () => {
    const { rerender } = card({ ...MDN, liveUrl: 'https://x.example/', liveUrlSource: 'pages', snapshot: snapshot(minutesAgo(11)) }, { postId: 'p1' })
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0]).toMatchObject({ path: DATA_ROUTES.postRepo('p1'), body: MDN })
    rerender(<RepoCard mode="live" repo={{ ...MDN, snapshot: snapshot(minutesAgo(12)) }} postId="p1" onViewCode={() => {}} onOpenLive={() => {}} />)
    await screen.findByText(/Code examples that accompany/)
    expect(puts()).toHaveLength(1)
  })

  it('refreshes a repo stored bare (a new post)', async () => {
    card(MDN, { postId: 'p1' })
    await waitFor(() => expect(puts()).toHaveLength(1))
  })

  it('leaves a snapshot under 10 minutes old alone, and refreshes nothing without a post or without data', async () => {
    card({ ...MDN, snapshot: snapshot(minutesAgo(9)) }, { postId: 'p1' })
    card(ref('octocat', 'Hello-World'))
    card(ref('fixture', 'missing'), { postId: 'p2' })
    await screen.findByText('My first repository on GitHub!')
    await screen.findByText('Preview unavailable')
    expect(puts()).toEqual([])
  })
})

describe('RepoAttachment live mode', () => {
  it('opens the live site GitHub found, and refreshes a bare repo', async () => {
    const onOpenLive = vi.fn()
    render(<RepoAttachment mode="live" repo={MDN} postId="p1" onViewCode={() => {}} onOpenLive={onOpenLive} />, { wrapper })
    expect(screen.getByRole('button', { name: 'View code' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Open app' }))
    expect(onOpenLive).toHaveBeenCalledWith(PAGES)
    await waitFor(() => expect(puts()).toHaveLength(1))
  })
})
