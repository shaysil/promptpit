// Comments on the post page (PLAN IM.20, IM-spec §5, §6): mentions inside them, and `/p/:postId#c-<commentId>` from a mention
// alert, which scrolls to the comment, focuses it and marks it for 2 s.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpDataLayer, DataProvider } from '@/data'
import { COMMENT, OTHER, ME, PATHS, data, post, server, sessionHandlers } from '@/data/http/test-server'
import type { Comment, User } from '@/data/types'
import { HIGHLIGHT_MS, commentIdOfHash } from '@/features/engagement/commentAnchor'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { PostDetailPage } from './PostDetailPage'

const ZED_ID = '01J00000000000000000000009'
const ZED: User = { ...OTHER, id: ZED_ID, handle: 'zed2', displayName: 'Zed Quill' }
const comment = (id: string, body: string, authorId = 'u2'): Comment => ({ ...COMMENT, id, authorId, body })

let comments: Comment[]
let scrolled: Array<{ id: string; options: unknown }>
const originalMatchMedia = window.matchMedia

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  comments = [comment('c1', 'First'), comment('c2', `Thanks <@${ZED_ID}>!`), comment('c3', 'שלום לכולם')]
  scrolled = []
  Element.prototype.scrollIntoView = vi.fn(function (this: Element, options?: unknown) {
    scrolled.push({ id: this.id, options })
  })
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.post}`, () => data({ ...post('p1', { authorId: 'u2', caption: 'Hello' }), latestLiker: {} } as never)),
    http.get(`*${PATHS.postComments}`, () => data(comments as never)),
    http.get(`*${PATHS.postLike}`, () => data({ liked: false })),
    http.get(`*${PATHS.users}`, () => data([ME, OTHER, ZED] as never)),
    http.get(`*${PATHS.userFriends}`, () => data([] as never)),
    http.get(`*${PATHS.user}`, ({ params }) => data((params.id === 'me' ? ME : OTHER) as never)),
  )
})
afterEach(() => {
  window.matchMedia = originalMatchMedia
  server.resetHandlers()
  server.events.removeAllListeners()
})

function reduced(on: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: on && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
}

function open(hash = '', history?: { entries: string[]; index: number }) {
  const client = new QueryClient()
  const router = createMemoryRouter(
    [
      { path: '/p/:postId', element: <PostDetailPage /> },
      { path: '/x', element: <p>elsewhere</p> },
    ],
    history ? { initialEntries: history.entries, initialIndex: history.index } : { initialEntries: [`/p/p1${hash}`] },
  )
  render(
    <QueryClientProvider client={client}>
      <DataProvider layer={createHttpDataLayer({ queryClient: client })}>
        <RouterProvider router={router} />
      </DataProvider>
    </QueryClientProvider>,
  )
  return router
}

const bubbleOf = (el: HTMLElement) => el.querySelector('[data-slot="comment-bubble"]')!
const commentEl = async (id: string) => {
  await screen.findByText(/First/)
  return document.getElementById(`c-${id}`)!
}

describe('mentions in comments', () => {
  it('shows a mention as a link with the current handle, and the comment keeps the direction of its words', async () => {
    open()
    const second = await commentEl('c2')
    const link = await within(second).findByRole('link', { name: '@zed2' })
    expect(link).toHaveAttribute('href', '/u/zed2')
    expect(link.querySelector('bdi')).toHaveAttribute('dir', 'ltr')
    expect(second).toHaveAccessibleName('Omar')
    expect(second.querySelector('p')).toHaveTextContent('Thanks @zed2!')
    expect(second.querySelector('p')).toHaveAttribute('dir', 'ltr')
    expect((await commentEl('c3')).querySelector('p')).toHaveAttribute('dir', 'rtl')
  })

  it('shows @unknown for a mention of somebody who is gone', async () => {
    comments = [comment('c1', 'First'), comment('c2', 'Bye <@01J000000000000000000000AA>')]
    open()
    const second = await commentEl('c2')
    await waitFor(() => expect(second.querySelector('p')).toHaveTextContent('Bye @unknown'))
    expect(within(second).queryByRole('link', { name: /@unknown/ })).toBeNull()
  })
})

describe('#c-<commentId> (IM-spec §6)', () => {
  it('reads the id from the hash and nothing else', () => {
    expect(commentIdOfHash('#c-01J')).toBe('01J')
    expect(commentIdOfHash('')).toBeNull()
    expect(commentIdOfHash('#c-')).toBeNull()
    expect(commentIdOfHash('#comments')).toBeNull()
    expect(commentIdOfHash('#c-%E0%A4%A')).toBeNull()
  })

  it('scrolls to the comment, focuses it and marks it for 2 seconds', async () => {
    reduced(false)
    open('#c-c2')
    const second = await commentEl('c2')
    await waitFor(() => expect(scrolled).toEqual([{ id: 'c-c2', options: { block: 'center', behavior: 'smooth' } }]))
    expect(second).toHaveFocus()
    await waitFor(() => expect(bubbleOf(second)).toHaveAttribute('data-highlighted', 'true'))
    expect(bubbleOf(await commentEl('c1'))).not.toHaveAttribute('data-highlighted')
    expect(HIGHLIGHT_MS).toBe(2000)
    await waitFor(() => expect(bubbleOf(second)).not.toHaveAttribute('data-highlighted'), { timeout: HIGHLIGHT_MS + 1500 })
  })

  it('under reduced motion it jumps, and the mark does not fade', async () => {
    reduced(true)
    open('#c-c2')
    const second = await commentEl('c2')
    await waitFor(() => expect(scrolled).toEqual([{ id: 'c-c2', options: { block: 'center', behavior: 'auto' } }]))
    await waitFor(() => expect(bubbleOf(second)).toHaveAttribute('data-highlighted', 'true'))
    expect(bubbleOf(second)).toHaveClass('motion-reduce:transition-none')
    await waitFor(() => expect(bubbleOf(second)).not.toHaveAttribute('data-highlighted'), { timeout: HIGHLIGHT_MS + 1500 })
  })

  it('acts once per arrival: an overlay that opens and closes keeps the hash and moves nothing', async () => {
    reduced(false)
    const router = open('#c-c2')
    const second = await commentEl('c2')
    await waitFor(() => expect(bubbleOf(second)).toHaveAttribute('data-highlighted', 'true'))
    expect(scrolled).toHaveLength(1)
    const field = screen.getByRole('combobox', { name: en.comments.field })
    field.focus()
    await act(() => router.navigate({ pathname: '/p/p1', search: '?view=image&post=p1&i=0', hash: '#c-c2' }))
    await act(() => router.navigate(-1))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(scrolled).toHaveLength(1)
    expect(second).not.toHaveFocus()
    expect(field).toHaveFocus()
  })

  it('does nothing when the page opens with an overlay already over it', async () => {
    reduced(false)
    const router = open('?view=image&post=p1&i=0#c-c2')
    await commentEl('c2')
    await new Promise((resolve) => setTimeout(resolve, 50))
    await act(() => router.navigate({ pathname: '/p/p1', hash: '#c-c2' }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(scrolled).toEqual([])
  })

  it('acts again for a different comment on the same post', async () => {
    reduced(false)
    const router = open('#c-c2')
    await commentEl('c2')
    await waitFor(() => expect(scrolled.map((s) => s.id)).toEqual(['c-c2']))
    await act(() => router.navigate('/p/p1#c-c3'))
    await waitFor(() => expect(scrolled.map((s) => s.id)).toEqual(['c-c2', 'c-c3']))
  })

  it('leaves the scroll to the router when the page is reached with Back or Forward', async () => {
    reduced(false)
    open('', { entries: ['/x', '/p/p1#c-c2'], index: 1 })
    await commentEl('c2')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(scrolled).toEqual([])
    expect(bubbleOf(document.getElementById('c-c2')!)).not.toHaveAttribute('data-highlighted')
  })

  it('acts on a link followed inside the app', async () => {
    reduced(false)
    const router = open('', { entries: ['/x'], index: 0 })
    await act(() => router.navigate('/p/p1#c-c2'))
    await commentEl('c2')
    await waitFor(() => expect(scrolled.map((s) => s.id)).toEqual(['c-c2']))
  })

  it('does nothing for a comment that is not on the post, and for a page opened without a hash', async () => {
    open('#c-gone')
    await commentEl('c1')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(scrolled).toEqual([])
    for (const el of document.querySelectorAll('[data-slot="comment-bubble"]')) expect(el).not.toHaveAttribute('data-highlighted')
  })

  it('does nothing without a hash', async () => {
    open()
    await commentEl('c1')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(scrolled).toEqual([])
  })

  it('waits for the comments when they arrive after the page', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get(`*${PATHS.postComments}`, async () => {
        await gate
        return data(comments as never)
      }),
    )
    open('#c-c3')
    await screen.findByRole('article')
    expect(scrolled).toEqual([])
    release()
    await waitFor(() => expect(scrolled.map((s) => s.id)).toEqual(['c-c3']))
  })
})
