// The hooks of reactions (PLAN UX.4): the cache shows a choice before the request resolves, and a failure gives one toast.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpDataLayer, DataProvider, useHasLiked, useMyReaction, usePost } from '@/data'
import { PATHS, data, failure, post, server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { toast } from '@/lib/toast'
import { useReact } from './useReact'
import { useToggleLike } from './useToggleLike'

let queryClient: QueryClient
let release: () => void
let gate: Promise<void>
/** What the post route says about the circles: the answer of the read that follows a change. */
let served: string[] | undefined

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  gate = new Promise((resolve) => (release = resolve))
  served = undefined
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.post}`, () => data({ ...post('p1', { authorId: 'u2', likeCount: served ? 3 : 2, ...(served ? { topReactions: served } : {}) } as never), latestLiker: {}, reactionOf: {} } as never)),
    http.get(`*${PATHS.postLike}`, () => data({ liked: false })),
  )
})
afterEach(() => {
  queryClient.clear()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <DataProvider layer={createHttpDataLayer({ queryClient, demoEnabled: false })}>{children}</DataProvider>
  </QueryClientProvider>
)
const mount = () =>
  renderHook(() => ({ mine: useMyReaction('p1'), liked: useHasLiked('p1'), post: usePost('p1'), react: useReact('p1'), toggle: useToggleLike('p1') }), {
    wrapper,
  })

describe('useReact and useToggleLike (UX-spec §9.4)', () => {
  it('useMyReaction reads none as null and useHasLiked stays a boolean', async () => {
    const { result } = mount()
    expect(result.current.mine).toBeUndefined()
    expect(result.current.liked).toBeUndefined()
    await waitFor(() => expect(result.current.mine).toBeNull())
    expect(result.current.liked).toBe(false)
  })

  it('shows the reaction and the count before the request resolves, and keeps the count when replacing', async () => {
    let last: unknown
    server.use(
      http.put(`*${PATHS.postLike}`, async ({ request }) => {
        last = await request.json()
        await gate
        served = ['fire']
        return data({ liked: true, likeCount: 3, reaction: 'fire', topReactions: ['fire'] })
      }),
    )
    const { result } = mount()
    await waitFor(() => expect(result.current.mine).toBeNull())
    await waitFor(() => expect(result.current.post.status).toBe('ready'))
    act(() => result.current.react('fire'))
    await waitFor(() => expect(result.current.mine).toBe('fire'))
    expect(result.current.liked).toBe(true)
    expect(result.current.post.data?.likeCount).toBe(3)
    expect(last).toEqual({ reaction: 'fire' })
    await act(async () => release())
    await waitFor(() => expect(result.current.post.data?.topReactions).toEqual(['fire']))
    expect(result.current.post.data?.likeCount).toBe(3)
  })

  it('a failed choice rolls back and shows one toast', async () => {
    const error = vi.spyOn(toast, 'error')
    server.use(
      http.put(`*${PATHS.postLike}`, async () => {
        await gate
        return failure(500, 'server_error')
      }),
    )
    const { result } = mount()
    await waitFor(() => expect(result.current.mine).toBeNull())
    await waitFor(() => expect(result.current.post.status).toBe('ready'))
    act(() => result.current.react('wow'))
    await waitFor(() => expect(result.current.mine).toBe('wow'))
    await act(async () => release())
    await waitFor(() => expect(result.current.mine).toBeNull())
    expect(result.current.post.data?.likeCount).toBe(2)
    expect(error).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith(en.common.actionFailed)
  })

  it('offline shows the offline toast', async () => {
    const error = vi.spyOn(toast, 'error')
    server.use(http.put(`*${PATHS.postLike}`, () => HttpResponse.error()))
    const { result } = mount()
    await waitFor(() => expect(result.current.mine).toBeNull())
    act(() => result.current.toggle())
    await waitFor(() => expect(error).toHaveBeenCalledWith(en.auth.error.offline))
    expect(result.current.mine).toBeNull()
  })

  it('a tap with a reaction set removes it', async () => {
    let method = ''
    server.use(
      http.get(`*${PATHS.postLike}`, () => data({ liked: true, reaction: 'laugh' })),
      http.delete(`*${PATHS.postLike}`, () => {
        method = 'DELETE'
        return data({ liked: false, likeCount: 1 })
      }),
    )
    const { result } = mount()
    await waitFor(() => expect(result.current.mine).toBe('laugh'))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.mine).toBeNull())
    await waitFor(() => expect(method).toBe('DELETE'))
  })
})
