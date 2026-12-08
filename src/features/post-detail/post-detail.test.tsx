import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createHttpDataLayer, DataProvider } from '@/data'
import { COMMENT, INFO, ME, OTHER, PATHS, data, empty, failure, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import type { Comment, Post } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { PostDetailPage } from './PostDetailPage'

let current: Post | null
let comments: Comment[]
let liker: unknown
let seen: Seen[]
let queryClient: QueryClient

const theirs = (extra: Record<string, unknown> = {}) => post('p1', { authorId: 'u2', caption: 'Hello', ...extra } as Partial<Post>)
const comment = (id: string, authorId: string, body: string): Comment => ({ ...COMMENT, id, authorId, body })

const handlers = () => [
  ...sessionHandlers(),
  http.get('*/api/data/posts/:id', () =>
    current ? data({ ...current, latestLiker: liker ? { p1: liker } : {} } as never) : failure(404, 'not_found'),
  ),
  http.get('*/api/data/posts/:id/comments', () => data(comments as never)),
  http.get(`*${PATHS.postLike}`, () => data({ liked: false })),
  http.get(`*${PATHS.user}`, ({ params }) => data((params.id === 'me' ? ME : OTHER) as never)),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  current = theirs()
  comments = []
  liker = undefined
  server.use(...handlers())
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

function open() {
  queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>feed screen</p> },
      { path: '/p/:postId', element: <PostDetailPage /> },
    ],
    { initialEntries: ['/p/p1'] },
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

const card = () => screen.findByRole('article')
const field = () => screen.getByRole('textbox', { name: en.comments.field })
const sent = (method: string) => seen.filter((r) => r.method === method)

describe('post page states', () => {
  it('shows a skeleton while loading, with Back already there', async () => {
    server.use(http.get('*/api/data/posts/:id', async () => delay('infinite')))
    open()
    expect(await screen.findByRole('status', { name: en.post.loading })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.common.back })).toHaveAttribute('href', '/')
  })

  it('says a missing post does not exist', async () => {
    current = null
    open()
    expect(await screen.findByText(en.post.notFound)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.post.home })).toHaveAttribute('href', '/')
  })

  it('offers Retry after a failure', async () => {
    server.use(http.get('*/api/data/posts/:id', () => failure(500, 'server'), { once: false }))
    open()
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    server.use(...handlers())
    await userEvent.click(retry)
    expect(await card()).toBeInTheDocument()
  })

  it('says it is offline, and keeps a typed comment for when it is back', async () => {
    open()
    await card()
    await userEvent.type(field(), 'half written')
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText(en.states.offline)).toBeInTheDocument()
    expect(screen.queryByRole('article')).toBeNull()
    act(() => onlineManager.setOnline(true))
    await card()
    expect(field()).toHaveValue('half written')
  })
})

describe('post card', () => {
  it('shows the header and caption, with the URL left to right inside a Hebrew sentence', async () => {
    current = theirs({ caption: 'תראו את הפרויקט החדש שבניתי השבוע https://a.example/x זה ממש נהדר', editedAt: '2026-01-04T00:00:00.000Z' })
    open()
    const article = await card()
    expect(within(article).getByRole('link', { name: 'Omar' })).toHaveAttribute('href', '/u/omar')
    expect(within(article).getByText(en.post.kind.text)).toBeInTheDocument()
    expect(within(article).getByText(en.post.edited)).toBeInTheDocument()
    const url = within(article).getByRole('link', { name: 'https://a.example/x' })
    expect(url).toHaveAttribute('dir', 'ltr')
    expect(url).toHaveAttribute('rel', 'noopener noreferrer')
    expect(url.closest('p')).toHaveAttribute('dir', 'rtl')
  })

  it('has no More menu and no zero counts for someone with no action', async () => {
    open()
    const article = await card()
    expect(within(article).queryByRole('button', { name: en.post.more })).toBeNull()
    expect(within(article).getByRole('button', { name: en.postCard.like })).toHaveTextContent('')
    expect(within(article).queryByText(/likes? this/)).toBeNull()
  })

  it('shows the likers line and likes in place', async () => {
    current = theirs({ likeCount: 3 })
    liker = OTHER
    server.use(http.put(`*${PATHS.postLike}`, () => {
      current = theirs({ likeCount: 4 })
      return data({ liked: true, likeCount: 4 })
    }))
    open()
    expect(await screen.findByText(/Omar.* and 2 others like this/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Like, 3 likes' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Like, 4 likes' })).toHaveAttribute('aria-pressed', 'true'))
  })

  it.each([
    ['the author', ME, 'me'],
    ['an admin', { ...ME, role: 'admin' as const }, 'u2'],
  ])('lets %s delete the post after a confirmation, then goes to the feed', async (_who, user, authorId) => {
    current = theirs({ authorId })
    server.use(
      http.get(`*${PATHS.me}`, () => data({ ...INFO, user } as never)),
      http.delete('*/api/data/posts/:id', () => empty()),
    )
    const router = open()
    await userEvent.click(await screen.findByRole('button', { name: en.post.more }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.post.delete }))
    expect(sent('DELETE')).toHaveLength(0)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.delete }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(sent('DELETE').map((r) => r.path)).toEqual(['/api/data/posts/p1'])
  })
})

describe('comments', () => {
  it('shows every comment in its own direction, with Delete only on your own', async () => {
    comments = [comment('c1', 'u2', '"No date" במקום לנחש, זה השינוי הכי חכם פה'), comment('c2', 'me', 'Mine'), comment('c3', 'u2', 'Third')]
    open()
    const list = await screen.findByRole('region', { name: en.comments.title })
    await waitFor(() => expect(within(list).getAllByRole('article')).toHaveLength(3))
    expect(within(list).getByText(/No date/)).toHaveAttribute('dir', 'rtl')
    expect(within(list).getAllByRole('button', { name: /Delete the comment/ })).toHaveLength(1)
  })

  it('deletes after a confirmation', async () => {
    comments = [comment('c2', 'me', 'Mine')]
    server.use(http.delete('*/api/data/comments/:id', () => {
      comments = []
      return empty()
    }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: /Delete the comment/ }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.delete }))
    await waitFor(() => expect(screen.queryByText('Mine')).toBeNull())
  })

  it('sends with Enter from 640 px and clears the field', async () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as never
    server.use(http.post('*/api/data/posts/:id/comments', () => {
      comments = [comment('c9', 'me', 'Great')]
      return data(comments[0] as never, 201)
    }))
    open()
    await card()
    expect(screen.getByRole('button', { name: en.comments.send })).toBeDisabled()
    await userEvent.type(field(), 'Great{Enter}')
    expect(await screen.findByRole('region', { name: en.comments.title })).toHaveTextContent('Great')
    expect(field()).toHaveValue('')
    expect(sent('POST')[0]!.body).toEqual({ body: 'Great' })
    window.matchMedia = original
  })

  it('keeps the text and says why when sending fails', async () => {
    server.use(http.post('*/api/data/posts/:id/comments', () => failure(429, 'rate_limited')))
    open()
    await card()
    await userEvent.type(field(), 'Again')
    await userEvent.click(screen.getByRole('button', { name: en.comments.send }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.comments.rateLimited)
    expect(field()).toHaveValue('Again')
  })

  it('counts from 1,800 characters and blocks 2,001', async () => {
    open()
    await card()
    await userEvent.click(field())
    await userEvent.paste('a'.repeat(2001))
    expect(screen.getByText('2001 / 2000')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.comments.send })).toBeDisabled()
    expect(field()).toHaveAttribute('aria-invalid', 'true')
  })
})
