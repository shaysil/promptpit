import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { useFocusMainOnNavigate } from '@/app/layouts/useFocusMainOnNavigate'
import { MAIN_ID } from '@/app/layouts/SkipLink'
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
  http.get(`*${PATHS.post}`, () =>
    current ? data({ ...current, latestLiker: liker ? { p1: liker } : {} } as never) : failure(404, 'not_found'),
  ),
  http.get(`*${PATHS.postComments}`, () => data(comments as never)),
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
  window.matchMedia = originalMatchMedia
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

function open(state?: unknown) {
  queryClient = new QueryClient()
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>feed screen</p> },
      { path: '/p/:postId', element: <PostDetailPage /> },
    ],
    { initialEntries: [{ pathname: '/p/p1', state }] },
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

/** The app's focus-main-on-navigate rule around the same routes. */
function Shell() {
  useFocusMainOnNavigate()
  return (
    <main id={MAIN_ID} tabIndex={-1}>
      <Outlet />
    </main>
  )
}

const card = () => screen.findByRole('article')
const field = () => screen.getByRole('combobox', { name: en.comments.field })
const sent = (method: string) => seen.filter((r) => r.method === method)

const originalMatchMedia = window.matchMedia
/** From 640 px up: Enter sends. Restored after each test. */
function wide() {
  window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as never
}
function slowComment() {
  return http.post(`*${PATHS.postComments}`, async () => {
    await delay(50)
    comments = [comment('c9', 'me', 'Once')]
    return data(comments[0] as never, 201)
  })
}

describe('post page states', () => {
  it('shows a skeleton while loading, with Back already there', async () => {
    server.use(http.get(`*${PATHS.post}`, async () => delay('infinite')))
    open()
    expect(await screen.findByRole('status', { name: en.post.loading })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.common.back })).toHaveAttribute('href', '/')
  })

  it('says a missing post does not exist', async () => {
    current = null
    open()
    expect(await screen.findByText(en.post.notFound)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: en.notFound.backToFeed })).toHaveAttribute('href', '/')
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="lost"]')).not.toBeNull()
  })

  it('offers Retry after a failure', async () => {
    server.use(http.get(`*${PATHS.post}`, () => failure(500, 'server'), { once: false }))
    open()
    const retry = await screen.findByRole('button', { name: en.states.retry }, { timeout: 5000 })
    expect(document.querySelector('svg[data-expression="error"]')).not.toBeNull()
    server.use(...handlers())
    await userEvent.click(retry)
    expect(await card()).toBeInTheDocument()
    expect(document.querySelector('svg[data-expression]')).toBeNull()
  })

  it('says it is offline, and keeps a typed comment for when it is back', async () => {
    open()
    await card()
    await userEvent.type(field(), 'half written')
    act(() => onlineManager.setOnline(false))
    expect(await screen.findByText(en.states.offline)).toBeInTheDocument()
    expect(screen.queryByRole('article')).toBeNull()
    expect(document.querySelectorAll('svg[data-expression]')).toHaveLength(1)
    expect(document.querySelector('svg[data-expression="offline"]')).not.toBeNull()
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
    expect(within(article).getByText(en.post.kind.text, { exact: false })).toBeInTheDocument()
    expect(within(article).getByText(en.post.edited)).toBeInTheDocument()
    const url = within(article).getByRole('link', { name: 'https://a.example/x' })
    expect(url).toHaveAttribute('dir', 'ltr')
    expect(url).toHaveAttribute('rel', 'noopener noreferrer')
    expect(url.closest('p')).toHaveAttribute('dir', 'rtl')
  })

  it('has a More menu with only Send in a message, and no zero counts, for someone with no other action', async () => {
    open()
    const article = await card()
    expect(within(article).getByRole('button', { name: en.post.more })).toBeInTheDocument()
    expect(within(article).getByRole('button', { name: en.postCard.like })).toHaveTextContent(/^Like$/)
    expect(within(article).getByRole('button', { name: en.postCard.comment })).toHaveTextContent(/^Comment$/)
    expect(within(article).queryByText(/likes? this/)).toBeNull()
    expect(article.querySelector('[data-slot="counts-row"]')).toBeNull()
  })

  it('shows the likers line and likes in place', async () => {
    current = theirs({ likeCount: 3 })
    liker = OTHER
    server.use(http.put(`*${PATHS.postLike}`, () => {
      current = theirs({ likeCount: 4 })
      return data({ liked: true, likeCount: 4 })
    }))
    open()
    expect(await screen.findByRole('button', { name: /Omar.* and 2 others like this/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Like' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Like' })).toHaveAttribute('aria-pressed', 'true'))
    expect(await screen.findByRole('button', { name: /Omar.* and 3 others like this/ })).toBeInTheDocument()
  })

  it('focuses the comment field from Comment in the card, and on arrival from a feed card\'s Comment', async () => {
    open()
    await card()
    expect(field()).not.toHaveFocus()
    await userEvent.click(within(await card()).getByRole('button', { name: en.postCard.comment }))
    expect(field()).toHaveFocus()
  })

  it('has the comment field focused when it arrives from a feed card\'s Comment', async () => {
    open({ focusComment: true })
    await card()
    expect(field()).toHaveFocus()
  })

  it('keeps the focus in the comment field when the page is already cached, then forgets the request', async () => {
    queryClient = new QueryClient()
    const router = createMemoryRouter([
      {
        element: <Shell />,
        children: [
          { path: '/', element: <p>feed screen</p> },
          { path: '/p/:postId', element: <PostDetailPage /> },
        ],
      },
    ], { initialEntries: ['/p/p1'] })
    render(
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={createHttpDataLayer({ queryClient })}>
          <RouterProvider router={router} />
        </DataProvider>
      </QueryClientProvider>,
    )
    await card()
    await act(() => router.navigate('/'))
    await act(() => router.navigate('/p/p1', { state: { focusComment: true } }))
    await card()
    expect(field()).toHaveFocus()
    await waitFor(() => expect(router.state.location.state).toBeNull())
    expect(router.state.historyAction).toBe('REPLACE')
    expect(router.state.location.pathname).toBe('/p/p1')
    expect(field()).toHaveFocus()
  })

  it('is full-bleed on phones: the card reaches past the page gutter', async () => {
    open()
    expect(await card()).toHaveClass('max-sm:-mx-2.5')
  })

  it('opens the likers list from the likers line (the list itself is M4.1)', async () => {
    current = theirs({ likeCount: 1 })
    liker = OTHER
    const router = open()
    await userEvent.click(await screen.findByRole('button', { name: /Omar.* likes this/ }))
    expect(router.state.location.search).toBe('?view=likers&post=p1')
  })

  it('a double tap on Like ends unliked: the last tap wins, with one request in flight at most (§6.7)', async () => {
    // The server's own state, and how many like/unlike requests it is serving at once.
    let liked = false
    let inFlight = 0
    let most = 0
    const serve = (next: boolean) => async () => {
      most = Math.max(most, (inFlight += 1))
      await delay(50)
      inFlight -= 1
      liked = next
      return data({ liked, likeCount: liked ? 1 : 0 })
    }
    server.use(http.put(`*${PATHS.postLike}`, serve(true)), http.delete(`*${PATHS.postLike}`, serve(false)))
    open()
    await card()
    const like = screen.getByRole('button', { name: en.postCard.like })
    // When the taps have settled the page reads the post again: that read is the signal that nothing more goes out.
    const postReads = () => seen.filter((r) => r.method === 'GET' && r.path === PATHS.post.replace(':id', 'p1')).length
    const before = postReads()
    act(() => {
      fireEvent.click(like)
      fireEvent.click(like)
    })
    await waitFor(() => expect(postReads()).toBeGreaterThan(before), { timeout: 5000 })
    expect(inFlight).toBe(0)
    expect(liked).toBe(false)
    expect(most).toBeLessThanOrEqual(1)
    // Either the second tap came before anything went out (no request), or the like went out and the unlike after it.
    const writes = seen.filter((r) => r.method !== 'GET' && r.path.endsWith('/like')).map((r) => r.method)
    expect([[], ['PUT', 'DELETE']]).toContainEqual(writes)
    expect(screen.getByRole('button', { name: en.postCard.like })).toHaveAttribute('aria-pressed', 'false')
  })

  it.each([
    ['the author', ME, 'me'],
    ['an admin', { ...ME, role: 'admin' as const }, 'u2'],
  ])('lets %s delete the post after a confirmation, then goes to the feed', async (_who, user, authorId) => {
    current = theirs({ authorId })
    server.use(
      http.get(`*${PATHS.me}`, () => data({ ...INFO, user } as never)),
      http.delete(`*${PATHS.post}`, () => empty()),
    )
    const router = open()
    await userEvent.click(await screen.findByRole('button', { name: en.post.more }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.post.delete }))
    expect(sent('DELETE')).toHaveLength(0)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.delete }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(sent('DELETE').map((r) => r.path)).toEqual([PATHS.post.replace(':id', 'p1')])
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
    expect(within(list).getAllByRole('button', { name: en.comments.edit })).toHaveLength(1)
  })

  it('shows "edited" on an edited comment only', async () => {
    comments = [comment('c1', 'u2', 'Plain'), { ...comment('c2', 'u2', 'Changed'), editedAt: '2026-01-04T00:00:00.000Z' }]
    open()
    const list = await screen.findByRole('region', { name: en.comments.title })
    const [plain, changed] = await within(list).findAllByRole('article')
    expect(within(plain!).queryByText(en.comments.edited)).toBeNull()
    expect(within(changed!).getByText(en.comments.edited)).toBeInTheDocument()
  })

  it('keeps the caret where it is put while editing in the middle of a comment', async () => {
    comments = [comment('c2', 'me', 'Mine')]
    open()
    await userEvent.click(await screen.findByRole('button', { name: en.comments.edit }))
    const editField = screen.getByRole('combobox', { name: en.comments.editField }) as HTMLTextAreaElement
    // Opens with the caret after the text.
    expect(editField.selectionStart).toBe(4)
    editField.setSelectionRange(2, 2)
    await userEvent.keyboard('XY')
    expect(editField).toHaveValue('MiXYne')
    expect(editField.selectionStart).toBe(4)
  })

  it('lets the author edit a comment in place; it then shows "edited" and focus returns to Edit', async () => {
    comments = [comment('c2', 'me', 'Mine')]
    server.use(http.patch(`*${PATHS.comment}`, async ({ request }) => {
      const { body } = (await request.json()) as { body: string }
      comments = [{ ...comment('c2', 'me', body), editedAt: '2026-01-04T00:00:00.000Z' }]
      return data(comments[0] as never)
    }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: en.comments.edit }))
    const editField = screen.getByRole('combobox', { name: en.comments.editField })
    expect(editField).toHaveValue('Mine')
    expect(editField).toHaveFocus()
    expect(editField).toHaveAttribute('dir', 'auto')
    // While editing, the comment's own buttons step aside.
    expect(screen.queryByRole('button', { name: /Delete the comment/ })).toBeNull()
    await userEvent.clear(editField)
    await userEvent.type(editField, 'Mine, better')
    await userEvent.click(screen.getByRole('button', { name: en.common.save }))
    const item = await screen.findByText('Mine, better')
    expect(within(item.closest('article')!).getByText(en.comments.edited)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: en.comments.editField })).toBeNull()
    expect(sent('PATCH')).toEqual([expect.objectContaining({ path: PATHS.comment.replace(':id', 'c2'), body: { body: 'Mine, better' } })])
    await waitFor(() => expect(screen.getByRole('button', { name: en.comments.edit })).toHaveFocus())
  })

  it('shows the saved text at once, before the comments are fetched again', async () => {
    comments = [comment('c2', 'me', 'Mine')]
    server.use(http.patch(`*${PATHS.comment}`, () => {
      // From here the list never answers: only the saved comment can change what is shown.
      server.use(http.get(`*${PATHS.postComments}`, () => delay('infinite')))
      return data({ ...comment('c2', 'me', 'Mine, at once'), editedAt: '2026-01-04T00:00:00.000Z' } as never)
    }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: en.comments.edit }))
    await userEvent.type(screen.getByRole('combobox', { name: en.comments.editField }), ', at once')
    await userEvent.click(screen.getByRole('button', { name: en.common.save }))
    expect(await screen.findByText('Mine, at once')).toBeInTheDocument()
    expect(screen.queryByText('Mine')).toBeNull()
  })

  it('cancels an edit with Cancel or Escape and sends nothing', async () => {
    comments = [comment('c2', 'me', 'Mine')]
    open()
    await userEvent.click(await screen.findByRole('button', { name: en.comments.edit }))
    await userEvent.type(screen.getByRole('combobox', { name: en.comments.editField }), ' more')
    await userEvent.click(screen.getByRole('button', { name: en.common.cancel }))
    expect(screen.getByText('Mine')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.comments.edit })).toHaveFocus()

    await userEvent.click(screen.getByRole('button', { name: en.comments.edit }))
    expect(screen.getByRole('combobox', { name: en.comments.editField })).toHaveValue('Mine')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('combobox', { name: en.comments.editField })).toBeNull()
    expect(sent('PATCH')).toHaveLength(0)
  })

  it('keeps the edited text and says why when saving fails', async () => {
    comments = [comment('c2', 'me', 'Mine')]
    server.use(http.patch(`*${PATHS.comment}`, () => failure(429, 'rate_limited')))
    open()
    await userEvent.click(await screen.findByRole('button', { name: en.comments.edit }))
    const editField = screen.getByRole('combobox', { name: en.comments.editField })
    await userEvent.type(editField, ' again')
    await userEvent.click(screen.getByRole('button', { name: en.common.save }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.comments.rateLimited)
    expect(editField).toHaveValue('Mine again')
  })

  it('blocks saving an edit of 2,001 characters, and an empty one', async () => {
    comments = [comment('c2', 'me', 'Mine')]
    open()
    await userEvent.click(await screen.findByRole('button', { name: en.comments.edit }))
    const editField = screen.getByRole('combobox', { name: en.comments.editField })
    await userEvent.clear(editField)
    expect(screen.getByRole('button', { name: en.common.save })).toBeDisabled()
    await userEvent.paste('a'.repeat(2001))
    expect(screen.getByText('2001 / 2000')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.common.save })).toBeDisabled()
    expect(editField).toHaveAttribute('aria-invalid', 'true')
  })

  it('draws a comment as NETWORK §7: a 32 px avatar, a --surface bubble, name and text roles; the field is 48 px', async () => {
    comments = [comment('c1', 'u2', 'Looks good')]
    open()
    const list = await screen.findByRole('region', { name: en.comments.title })
    const item = await within(list).findByRole('article')
    expect(item.querySelector('[data-slot="avatar"]')).toHaveClass('size-8')
    expect(item.querySelector('[data-slot="comment-bubble"]')).toHaveClass('rounded-panel', 'bg-surface')
    expect(within(item).getByRole('link', { name: 'Omar' })).toHaveClass('text-label')
    expect(within(item).getByText('Looks good')).toHaveClass('text-body')
    expect(field()).toHaveClass('min-h-12')
  })

  it('deletes after a confirmation', async () => {
    comments = [comment('c2', 'me', 'Mine')]
    server.use(http.delete(`*${PATHS.comment}`, () => {
      comments = []
      return empty()
    }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: /Delete the comment/ }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.delete }))
    await waitFor(() => expect(screen.queryByText('Mine')).toBeNull())
  })

  it('sends with Enter from 640 px and clears the field', async () => {
    wide()
    server.use(http.post(`*${PATHS.postComments}`, () => {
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
  })

  it('sends once on a double click', async () => {
    server.use(slowComment())
    open()
    await card()
    await userEvent.type(field(), 'Once')
    const button = screen.getByRole('button', { name: en.comments.send })
    // Both clicks land before React re-renders, so only a ref guard can stop the second.
    act(() => {
      fireEvent.click(button)
      fireEvent.click(button)
    })
    await waitFor(() => expect(field()).toHaveValue(''))
    expect(sent('POST')).toHaveLength(1)
  })

  it('sends once on a double Enter', async () => {
    wide()
    server.use(slowComment())
    open()
    await card()
    await userEvent.type(field(), 'Once')
    act(() => {
      fireEvent.keyDown(field(), { key: 'Enter' })
      fireEvent.keyDown(field(), { key: 'Enter' })
    })
    await waitFor(() => expect(field()).toHaveValue(''))
    expect(sent('POST')).toHaveLength(1)
  })

  it('lets an admin delete another member\'s comment', async () => {
    comments = [comment('c1', 'u2', 'Theirs')]
    server.use(
      http.get(`*${PATHS.me}`, () => data({ ...INFO, user: { ...ME, role: 'admin' as const } } as never)),
      http.delete(`*${PATHS.comment}`, () => {
        comments = []
        return empty()
      }),
    )
    open()
    await userEvent.click(await screen.findByRole('button', { name: /Delete the comment/ }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.delete }))
    await waitFor(() => expect(screen.queryByText('Theirs')).toBeNull())
    expect(screen.queryByRole('button', { name: en.comments.edit })).toBeNull()
    expect(sent('DELETE').map((r) => r.path)).toEqual([PATHS.comment.replace(':id', 'c1')])
  })

  it('moves focus to the comment field after a comment is deleted', async () => {
    comments = [comment('c2', 'me', 'Mine')]
    server.use(http.delete(`*${PATHS.comment}`, () => {
      comments = []
      return empty()
    }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: /Delete the comment/ }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.common.delete }))
    await waitFor(() => expect(screen.queryByText('Mine')).toBeNull())
    await waitFor(() => expect(field()).toHaveFocus())
  })

  it('keeps the text and says why when sending fails', async () => {
    server.use(http.post(`*${PATHS.postComments}`, () => failure(429, 'rate_limited')))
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
