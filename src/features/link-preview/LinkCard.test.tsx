// The link card in the feed (SPEC §6.6): it renders from the snapshot stored on the post and never asks the server.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { DataProvider, createHttpDataLayer } from '@/data'
import { PATHS, data, post, record, server } from '@/data/http/test-server'
import type { Post } from '@/data/types'
import { initI18n } from '@/i18n'
import { PostBody } from '@/features/post-card/PostBody'
import { SAMPLE_SITES } from '@shared/link-fixtures.ts'

const AUTHOR = { displayName: 'Omar Haddad' }

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
})

const stored = { url: 'https://articles.example.com/prompt-patterns', ...SAMPLE_SITES['articles.example.com']!, fetchedAt: '2026-12-01T10:00:00.000Z' }
const linkPost = (extra: Record<string, unknown>) => post('p', { type: 'link', url: stored.url, ...extra } as Partial<Post>)

function mount(ui: Post) {
  const queryClient = new QueryClient()
  return render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <PostBody author={AUTHOR} post={ui} live />
      </DataProvider>
    </QueryClientProvider>,
  )
}

describe('LinkCard in a post', () => {
  it('renders the stored snapshot and sends no request to the link-preview route', async () => {
    let hits = 0
    server.use(http.get(`*${PATHS.linkPreview}`, () => (hits++, data(stored))))
    const seen = record()
    mount(linkPost({ preview: stored }))
    const card = screen.getByRole('link', { name: /Ten prompt patterns that work/ })
    expect(card).toHaveAttribute('href', stored.url)
    expect(within(card).getByText('Example Articles')).toBeInTheDocument()
    expect(within(card).getByText(/same good answer twice/)).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(hits).toBe(0)
    expect(seen).toEqual([])
  })

  it('renders the plain domain row for a post without a snapshot, also without a request', async () => {
    const seen = record()
    mount(linkPost({}))
    expect(screen.getByRole('link', { name: /articles\.example\.com/ })).toHaveAttribute('href', stored.url)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(seen).toEqual([])
  })

  it('always shows the real host next to the site name the page claims', () => {
    mount(linkPost({ url: 'https://evil.example/login', preview: { url: 'https://evil.example/login', title: 'Sign in', siteName: 'GitHub', fetchedAt: stored.fetchedAt } }))
    const card = screen.getByRole('link')
    expect(within(card).getByText('GitHub')).toBeInTheDocument()
    expect(within(card).getByText('evil.example')).toHaveAttribute('dir', 'ltr')
  })

  it('sets the direction of a Hebrew title from its letters, and keeps the card as one 12 px panel', () => {
    const hebrew = { url: 'https://maamar.example.com/', ...SAMPLE_SITES['maamar.example.com']!, fetchedAt: stored.fetchedAt }
    mount(linkPost({ url: hebrew.url, preview: hebrew }))
    expect(screen.getByText('עשרה דפוסי פרומפט שעובדים')).toHaveAttribute('dir', 'rtl')
    expect(screen.getByRole('link').className).toContain('rounded-panel')
  })
})
