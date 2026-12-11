import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpDataLayer, DataProvider, usePost } from '@/data'
import { OTHER, PATHS, data, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { PostCard } from './PostCard'

let seen: Seen[]
let release: () => void
let gate: Promise<void>

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  gate = new Promise((resolve) => (release = resolve))
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.post}`, () => data({ ...post('p1', { authorId: 'u2', likeCount: 2 }), latestLiker: {} } as never)),
    http.get(`*${PATHS.postLike}`, () => data({ liked: false })),
    http.get(`*${PATHS.user}`, () => data(OTHER as never)),
  )
  seen = record()
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  vi.restoreAllMocks()
})

function Card() {
  const { data: current } = usePost('p1')
  return current ? <PostCard post={current} /> : null
}

function open() {
  const queryClient = new QueryClient()
  const router = createMemoryRouter([{ path: '/', element: <Card /> }])
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <RouterProvider router={router} />
      </DataProvider>
    </QueryClientProvider>,
  )
}

const like = () => screen.findByRole('button', { name: en.postCard.like })
const counts = async () => (await screen.findByRole('article')).querySelector('[data-slot="likers-heart"]')?.parentElement
const likesShown = async () => (await counts())?.textContent

describe('Like (SPEC §6.7)', () => {
  it('flips aria-pressed and the count before the request resolves, and sends one PUT however fast the taps are', async () => {
    server.use(
      http.put(`*${PATHS.postLike}`, async () => {
        await gate
        return data({ liked: true, likeCount: 3 })
      }),
    )
    open()
    const button = await like()
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'false'))
    await waitFor(async () => expect(await likesShown()).toBe('2 likes'))
    await userEvent.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    expect(await likesShown()).toBe('3 likes')
    // A tap while the like is on its way does nothing.
    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    release()
    await waitFor(() => expect(seen.filter((s) => s.method === 'PUT')).toHaveLength(1))
    expect(seen.filter((s) => s.method === 'DELETE')).toHaveLength(0)
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })

  it('rolls back and says it is offline when the like cannot be sent', async () => {
    const error = vi.spyOn(toast, 'error')
    server.use(
      http.put(`*${PATHS.postLike}`, async () => {
        await gate
        return HttpResponse.error()
      }),
    )
    open()
    const button = await like()
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'false'))
    await userEvent.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    expect(await likesShown()).toBe('3 likes')
    release()
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'false'))
    expect(await likesShown()).toBe('2 likes')
    expect(error).toHaveBeenCalledWith(en.auth.error.offline)
    expect(within(await screen.findByRole('article')).getByRole('button', { name: en.postCard.like })).toBe(button)
  })
})
