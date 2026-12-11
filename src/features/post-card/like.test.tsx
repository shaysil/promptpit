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
import { ME, OTHER, PATHS, data, post, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { PostCard } from './PostCard'

let seen: Seen[]
let release: () => void
let gate: Promise<void>
/** The like count the server reports for p1 (a refetch after a like must not undo it). */
let served: number

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  gate = new Promise((resolve) => (release = resolve))
  served = 2
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.post}`, () => data({ ...post('p1', { authorId: 'u2', likeCount: served }), latestLiker: {} } as never)),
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

/** A like route whose answers wait: `release()` lets the oldest request of the method answer. */
function gated(method: 'put' | 'delete', answer: () => Response) {
  const waiting: Array<() => void> = []
  return {
    handler: http[method](`*${PATHS.postLike}`, async () => {
      await new Promise<void>((resolve) => waiting.push(resolve))
      return answer()
    }),
    arrived: () => waiting.length,
    release: () => waiting.shift()!(),
  }
}
const sent = (method: string) => seen.filter((s) => s.method === method).length
const pressed = (button: HTMLElement, value: boolean) => expect(button).toHaveAttribute('aria-pressed', String(value))

const like = () => screen.findByRole('button', { name: en.postCard.like })
const counts = async () => (await screen.findByRole('article')).querySelector('[data-slot="likers-heart"]')?.parentElement
const likesShown = async () => (await counts())?.textContent

describe('Like (SPEC §6.7)', () => {
  it('flips aria-pressed and the count before the request resolves', async () => {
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

  describe('taps while a request is on its way: the last intent wins', () => {
    it('like then unlike: flips twice at once, then ends unliked after exactly one PUT and one DELETE', async () => {
      const put = gated('put', () => {
        served = 3
        return data({ liked: true, likeCount: 3 })
      })
      const del = gated('delete', () => {
        served = 2
        return data({ liked: false, likeCount: 2 })
      })
      server.use(put.handler, del.handler)
      open()
      const button = await like()
      await waitFor(async () => expect(await likesShown()).toBe('2 likes'))
      await userEvent.click(button)
      await waitFor(() => pressed(button, true))
      await userEvent.click(button)
      pressed(button, false)
      expect(await likesShown()).toBe('2 likes')
      await waitFor(() => expect(put.arrived()).toBe(1))
      // One request in flight: the unlike waits for the like.
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(del.arrived()).toBe(0)
      expect(sent('DELETE')).toBe(0)
      put.release()
      // The unlike goes out when the like has settled, and the button never shows the like again.
      await waitFor(() => expect(del.arrived()).toBe(1))
      pressed(button, false)
      expect(await likesShown()).toBe('2 likes')
      del.release()
      await waitFor(() => expect(sent('DELETE')).toBe(1))
      await waitFor(async () => expect(await likesShown()).toBe('2 likes'))
      pressed(button, false)
      expect(seen.filter((s) => s.method === 'PUT' || s.method === 'DELETE').map((s) => s.method)).toEqual(['PUT', 'DELETE'])
    })

    it('like, unlike, like: ends liked with one PUT in flight and nothing more to send', async () => {
      const put = gated('put', () => {
        served = 3
        return data({ liked: true, likeCount: 3 })
      })
      const del = gated('delete', () => {
        served = 2
        return data({ liked: false, likeCount: 2 })
      })
      server.use(put.handler, del.handler)
      open()
      const button = await like()
      await waitFor(async () => expect(await likesShown()).toBe('2 likes'))
      await userEvent.click(button)
      await waitFor(() => pressed(button, true))
      await userEvent.click(button)
      await userEvent.click(button)
      pressed(button, true)
      expect(await likesShown()).toBe('3 likes')
      await waitFor(() => expect(put.arrived()).toBe(1))
      // One request in flight: nothing else goes out while the like is on its way.
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(del.arrived()).toBe(0)
      expect(sent('DELETE')).toBe(0)
      expect(sent('PUT')).toBe(1)
      put.release()
      await waitFor(() => expect(sent('PUT')).toBe(1))
      // Give a stray second request time to show up.
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(sent('PUT')).toBe(1)
      expect(sent('DELETE')).toBe(0)
      pressed(button, true)
      expect(await likesShown()).toBe('3 likes')
    })

    it('like, unlike (sent), like: PUT, DELETE, PUT one at a time, and the server ends liked', async () => {
      let inFlight = 0
      let most = 0
      const track = (answer: () => Response) => () => {
        inFlight -= 1
        return answer()
      }
      const put = gated(
        'put',
        track(() => {
          served = 3
          return data({ liked: true, likeCount: 3 })
        }),
      )
      const del = gated(
        'delete',
        track(() => {
          served = 2
          return data({ liked: false, likeCount: 2 })
        }),
      )
      server.events.on('request:start', ({ request }) => {
        if (new URL(request.url).pathname.endsWith('/like') && request.method !== 'GET') most = Math.max(most, (inFlight += 1))
      })
      server.use(put.handler, del.handler)
      open()
      const button = await like()
      await waitFor(async () => expect(await likesShown()).toBe('2 likes'))
      await userEvent.click(button)
      await waitFor(() => pressed(button, true))
      await userEvent.click(button)
      await waitFor(() => expect(put.arrived()).toBe(1))
      put.release()
      // The like has settled and the unlike is on its way: a third tap now waits for it.
      await waitFor(() => expect(del.arrived()).toBe(1))
      await userEvent.click(button)
      pressed(button, true)
      expect(await likesShown()).toBe('3 likes')
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(put.arrived()).toBe(0)
      expect(sent('PUT')).toBe(1)
      del.release()
      await waitFor(() => expect(put.arrived()).toBe(1))
      expect(sent('DELETE')).toBe(1)
      pressed(button, true)
      put.release()
      await waitFor(() => expect(sent('PUT')).toBe(2))
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(seen.filter((s) => s.method === 'PUT' || s.method === 'DELETE').map((s) => s.method)).toEqual(['PUT', 'DELETE', 'PUT'])
      expect(most).toBe(1)
      pressed(button, true)
      expect(await likesShown()).toBe('3 likes')
    })

    it('a failure after two taps rolls back to the last confirmed state and shows one toast', async () => {
      const error = vi.spyOn(toast, 'error')
      const put = gated('put', () => {
        served = 3
        return data({ liked: true, likeCount: 3 })
      })
      const del = gated('delete', () => HttpResponse.error())
      server.use(put.handler, del.handler)
      open()
      const button = await like()
      await waitFor(async () => expect(await likesShown()).toBe('2 likes'))
      await userEvent.click(button)
      await waitFor(() => pressed(button, true))
      await userEvent.click(button)
      await waitFor(() => expect(put.arrived()).toBe(1))
      put.release()
      await waitFor(() => expect(del.arrived()).toBe(1))
      del.release()
      // The like was confirmed; the unlike failed: back to liked.
      await waitFor(() => pressed(button, true))
      expect(await likesShown()).toBe('3 likes')
      expect(error).toHaveBeenCalledTimes(1)
      expect(error).toHaveBeenCalledWith(en.auth.error.offline)
    })

    it('a failed first request after several taps rolls back to unliked with one toast', async () => {
      const error = vi.spyOn(toast, 'error')
      const put = gated('put', () => HttpResponse.error())
      server.use(put.handler)
      open()
      const button = await like()
      await waitFor(async () => expect(await likesShown()).toBe('2 likes'))
      await userEvent.click(button)
      await waitFor(() => pressed(button, true))
      await userEvent.click(button)
      await userEvent.click(button)
      pressed(button, true)
      await waitFor(() => expect(put.arrived()).toBe(1))
      put.release()
      await waitFor(() => pressed(button, false))
      expect(await likesShown()).toBe('2 likes')
      expect(error).toHaveBeenCalledTimes(1)
      expect(sent('DELETE')).toBe(0)
    })
  })

  it('drops your name from the likers line as soon as you unlike, and puts it back on a failure', async () => {
    server.use(
      http.get(`*${PATHS.post}`, () =>
        data({ ...post('p1', { authorId: 'u2', likeCount: 2 }), latestLiker: { p1: ME } } as never),
      ),
      http.get(`*${PATHS.postLike}`, () => data({ liked: true })),
    )
    const del = gated('delete', () => HttpResponse.error())
    server.use(del.handler)
    open()
    const button = await like()
    await waitFor(() => pressed(button, true))
    await waitFor(async () => expect(await likesShown()).toContain(ME.displayName))
    await userEvent.click(button)
    pressed(button, false)
    expect(await likesShown()).toBe('1 like')
    await waitFor(() => expect(del.arrived()).toBe(1))
    expect(await likesShown()).toBe('1 like')
    del.release()
    await waitFor(() => pressed(button, true))
    await waitFor(async () => expect(await likesShown()).toContain(ME.displayName))
  })
})
