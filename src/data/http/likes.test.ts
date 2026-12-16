// Reactions in LikesRepo (PLAN UX.4, UX-spec §8.8, §9.4): one channel for each post that holds `Reaction | null`, one request at a time,
// the last wish wins, and a failure shows the last state the server confirmed.
import { QueryClient, onlineManager } from '@tanstack/react-query'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reaction } from '@shared/domain/types.ts'
import { OTHER, data, failure, page, post, record, server, sessionHandlers, type Seen } from './test-server'
import type { DataLayer } from '../repos'
import type { Post } from '../types'
import { keys } from './keys'
import { createHttpDataLayer } from './layer'
import type { HttpSession } from './session'

let queryClient: QueryClient
let layer: DataLayer
let seen: Seen[]

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  server.use(...sessionHandlers())
  seen = record()
})
afterEach(() => {
  queryClient.clear()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  localStorage.clear() // the session hint of a sign-in
})

const LIKE = '*/api/data/posts/p1/like'
const writes = () => seen.filter((s) => s.path === '/api/data/posts/p1/like' && s.method !== 'GET')
const calls = () => writes().map((s) => (s.method === 'PUT' ? `PUT ${(s.body as { reaction?: string } | undefined)?.reaction}` : s.method))
const reactionOf = () => queryClient.getQueryData<Reaction | null>(keys.hasLiked('p1'))
const cached = () => queryClient.getQueryData<Post>(keys.post('p1'))

/** A route whose answers wait: `release()` answers the oldest request that has arrived. */
function gated(method: 'put' | 'delete', answer: (body: { reaction?: Reaction } | undefined) => Response) {
  const waiting: Array<() => void> = []
  return {
    handler: http[method](LIKE, async ({ request }) => {
      const text = await request.clone().text()
      const body = text ? (JSON.parse(text) as { reaction?: Reaction }) : undefined
      await new Promise<void>((resolve) => waiting.push(resolve))
      return answer(body)
    }),
    arrived: () => waiting.length,
    release: () => waiting.shift()!(),
  }
}

/** The server's answer to a PUT of `reaction` on a post that had `count` likes before. */
const liked = (reaction: Reaction, likeCount: number, topReactions?: Reaction[]) =>
  data({ liked: true, likeCount, reaction, ...(topReactions ? { topReactions } : {}) })

const settle = () => new Promise((resolve) => setTimeout(resolve, 40))

function seedPost(reaction: Reaction | null, likeCount = 2) {
  queryClient.setQueryData(keys.post('p1'), post('p1', { likeCount }))
  queryClient.setQueryData(keys.hasLiked('p1'), reaction)
}

describe('react and toggle (UX-spec §8.8)', () => {
  it('react shows the reaction and one more like before the request resolves, and sends an explicit body', async () => {
    const put = gated('put', (body) => liked(body!.reaction!, 3, ['like', 'fire']))
    server.use(put.handler)
    seedPost(null)
    const done = layer.likes.react('me', 'p1', 'fire')
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    expect(reactionOf()).toBe('fire')
    expect(cached()?.likeCount).toBe(3)
    expect(cached()?.topReactions).toBeUndefined() // the circles change when the server answers
    put.release()
    expect(await done).toMatchObject({ liked: true, reaction: 'fire' })
    expect(calls()).toEqual(['PUT fire'])
    expect(reactionOf()).toBe('fire')
    expect(cached()).toMatchObject({ likeCount: 3, topReactions: ['like', 'fire'] })
  })

  it('a tap sends an explicit { reaction: "like" } body, never an empty one', async () => {
    server.use(http.put(LIKE, () => liked('like', 3)))
    seedPost(null)
    await layer.likes.toggle('me', 'p1')
    expect(calls()).toEqual(['PUT like'])
  })

  it('replacing a reaction keeps the count and takes the new circles from the answer', async () => {
    const put = gated('put', (body) => liked(body!.reaction!, 2, ['wow']))
    server.use(put.handler)
    seedPost('fire')
    queryClient.setQueryData(keys.post('p1'), post('p1', { likeCount: 2, topReactions: ['fire'] }))
    const done = layer.likes.react('me', 'p1', 'wow')
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    expect(reactionOf()).toBe('wow')
    expect(cached()?.likeCount).toBe(2)
    expect(cached()?.topReactions).toEqual(['fire'])
    put.release()
    await done
    expect(cached()).toMatchObject({ likeCount: 2, topReactions: ['wow'] })
  })

  it('an answer without topReactions takes them away', async () => {
    server.use(http.put(LIKE, () => liked('like', 2)))
    seedPost('fire')
    queryClient.setQueryData(keys.post('p1'), post('p1', { likeCount: 2, topReactions: ['fire'] }))
    await layer.likes.react('me', 'p1', 'like')
    expect(cached()).not.toHaveProperty('topReactions')
  })

  it('choosing the reaction you already have sends nothing', async () => {
    seedPost('fire')
    await layer.likes.react('me', 'p1', 'fire')
    expect(writes()).toEqual([])
    expect(reactionOf()).toBe('fire')
    expect(cached()?.likeCount).toBe(2)
  })

  it('choosing what the server has, with nothing cached, reads it once and sends nothing more', async () => {
    server.use(http.get(LIKE, () => data({ liked: true, reaction: 'fire' })))
    queryClient.setQueryData(keys.post('p1'), post('p1', { likeCount: 2 }))
    await layer.likes.react('me', 'p1', 'fire')
    await settle()
    expect(seen.filter((s) => s.path.startsWith('/api/data/posts/p1'))).toEqual([expect.objectContaining({ method: 'GET', path: '/api/data/posts/p1/like' })])
    expect(cached()?.likeCount).toBe(2)
  })

  it('a no-op choice leaves a feed read on its way alone: it still seeds the reaction', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get('*/api/data/feed', async () => {
        await gate
        return data(page([post('p1')], { likedIds: ['p1'], reactionOf: { p1: 'fire' } }) as never)
      }),
    )
    seedPost('fire')
    const read = layer.posts.feed('me', { tab: 'everyone', filter: 'all', limit: 10 })
    await layer.likes.react('me', 'p1', 'fire')
    release()
    await read
    expect(reactionOf()).toBe('fire')
    expect(writes()).toEqual([])
  })

  it('a tap while a reaction is set removes it', async () => {
    const del = gated('delete', () => data({ liked: false, likeCount: 1 }))
    server.use(del.handler)
    seedPost('fire')
    const done = layer.likes.toggle('me', 'p1')
    await vi.waitFor(() => expect(del.arrived()).toBe(1))
    expect(reactionOf()).toBeNull()
    expect(cached()?.likeCount).toBe(1)
    del.release()
    expect(await done).toMatchObject({ liked: false, likeCount: 1 })
    expect(calls()).toEqual(['DELETE'])
    expect(reactionOf()).toBeNull()
  })

  it('the answer to an unlike sets the circles that remain, and takes them away when only likes remain', async () => {
    let answer: Reaction[] | undefined = ['wow']
    server.use(http.delete(LIKE, () => data({ liked: false, likeCount: 1, ...(answer ? { topReactions: answer } : {}) })), http.put(LIKE, () => liked('fire', 2)))
    seedPost('fire')
    queryClient.setQueryData(keys.post('p1'), post('p1', { likeCount: 2, topReactions: ['fire', 'wow'] }))
    await layer.likes.toggle('me', 'p1')
    expect(cached()).toMatchObject({ likeCount: 1, topReactions: ['wow'] })
    answer = undefined
    await layer.likes.react('me', 'p1', 'fire')
    await layer.likes.toggle('me', 'p1')
    expect(cached()).not.toHaveProperty('topReactions')
  })

  it('reads the reaction first when the cache does not know it', async () => {
    server.use(
      http.get(LIKE, () => data({ liked: true, reaction: 'laugh' })),
      http.delete(LIKE, () => data({ liked: false, likeCount: 0 })),
    )
    queryClient.setQueryData(keys.post('p1'), post('p1', { likeCount: 1 }))
    await layer.likes.toggle('me', 'p1')
    expect(seen.filter((s) => s.path === '/api/data/posts/p1/like').map((s) => s.method)).toEqual(['GET', 'DELETE'])
  })

  it('rapid fire, wow, fire sends one request and ends on fire', async () => {
    const put = gated('put', (body) => liked(body!.reaction!, 3, ['fire']))
    server.use(put.handler)
    seedPost(null)
    const first = layer.likes.react('me', 'p1', 'fire')
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    await layer.likes.react('me', 'p1', 'wow')
    expect(reactionOf()).toBe('wow')
    await layer.likes.react('me', 'p1', 'fire')
    expect(reactionOf()).toBe('fire')
    expect(put.arrived()).toBe(1)
    put.release()
    await first
    await settle()
    expect(calls()).toEqual(['PUT fire'])
    expect(reactionOf()).toBe('fire')
    expect(cached()?.likeCount).toBe(3)
  })

  it('fire then wow: one request at a time, then one more with the last wish', async () => {
    let inFlight = 0
    let most = 0
    const put = gated('put', (body) => {
      inFlight -= 1
      return liked(body!.reaction!, 3)
    })
    server.use(
      http.put(LIKE, () => {
        inFlight += 1
        most = Math.max(most, inFlight)
        return undefined
      }),
      put.handler,
    )
    seedPost(null)
    const first = layer.likes.react('me', 'p1', 'fire')
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    await layer.likes.react('me', 'p1', 'wow')
    expect(put.arrived()).toBe(1)
    put.release()
    await vi.waitFor(() => expect(put.arrived()).toBe(1)) // the second request is on its way
    put.release()
    await first
    expect(calls()).toEqual(['PUT fire', 'PUT wow'])
    expect(most).toBe(1)
    expect(reactionOf()).toBe('wow')
    expect(cached()?.likeCount).toBe(3)
  })

  it('a failure rolls back to the confirmed reaction, with the count, and rejects once', async () => {
    const put = gated('put', () => failure(500, 'server_error'))
    server.use(put.handler)
    seedPost('fire')
    const done = layer.likes.react('me', 'p1', 'wow').catch((error: unknown) => error)
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    expect(reactionOf()).toBe('wow')
    put.release()
    expect(await done).toMatchObject({ code: 'server' })
    expect(reactionOf()).toBe('fire')
    expect(cached()?.likeCount).toBe(2)
  })

  it('a failure of a new reaction takes the like away again', async () => {
    server.use(http.put(LIKE, () => failure(500, 'server_error')))
    seedPost(null)
    await expect(layer.likes.react('me', 'p1', 'fire')).rejects.toMatchObject({ code: 'server' })
    expect(reactionOf()).toBeNull()
    expect(cached()?.likeCount).toBe(2)
  })

  it('a failure after an answer rolls back to that answer, not to where the burst started', async () => {
    let n = 0
    const put = gated('put', (body) => (++n === 1 ? liked(body!.reaction!, 3) : failure(500, 'server_error')))
    server.use(put.handler)
    seedPost(null)
    const first = layer.likes.react('me', 'p1', 'fire').catch((error: unknown) => error)
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    await layer.likes.react('me', 'p1', 'wow')
    put.release()
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    put.release()
    expect(await first).toMatchObject({ code: 'server' })
    expect(calls()).toEqual(['PUT fire', 'PUT wow'])
    expect(reactionOf()).toBe('fire') // the server confirmed fire
    expect(cached()?.likeCount).toBe(3)
  })

  it('offline rolls back and rejects offline', async () => {
    server.use(http.put(LIKE, () => HttpResponse.error()))
    seedPost(null)
    await expect(layer.likes.react('me', 'p1', 'fire')).rejects.toMatchObject({ code: 'offline' })
    expect(reactionOf()).toBeNull()
    expect(cached()?.likeCount).toBe(2)
  })

  it('stops after the server answers something else than the person asked: no loop', async () => {
    server.use(http.put(LIKE, () => liked('like', 3)))
    seedPost(null)
    await layer.likes.react('me', 'p1', 'fire')
    await settle()
    expect(writes()).toHaveLength(1)
    expect(reactionOf()).toBe('like')
  })

  it('the person asks again during the request, against a server that always answers like: two PUTs, ends on like', async () => {
    const put = gated('put', () => liked('like', 3))
    server.use(put.handler)
    seedPost(null)
    const first = layer.likes.react('me', 'p1', 'fire')
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    await layer.likes.react('me', 'p1', 'wow')
    put.release()
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    put.release()
    await first
    await settle()
    expect(calls()).toEqual(['PUT fire', 'PUT wow'])
    expect(reactionOf()).toBe('like')
    expect(cached()?.likeCount).toBe(3)
  })

  it('refuses another person without a request', async () => {
    await expect(layer.likes.react('u2', 'p1', 'fire')).rejects.toMatchObject({ code: 'forbidden' })
    expect(seen.filter((s) => s.path.endsWith('/like'))).toEqual([])
  })
})

describe('the person changes in the middle of a request', () => {
  const signedInAs = () => [
    http.post('*/api/auth/sign-in/email', () => HttpResponse.json({ user: { id: 'u2' } })),
    http.get('*/api/auth/get-session', () => HttpResponse.json({ user: { id: 'u2' } })),
    http.get('*/api/data/me', () => data({ user: OTHER, email: 'omar@example.test', onboarded: true } as never)),
  ]

  it('sends no follow-up request for the next cookie and writes nothing when the old answer comes', async () => {
    const put = gated('put', (body) => liked(body!.reaction!, 3, ['fire']))
    server.use(put.handler)
    seedPost(null)
    const first = layer.likes.react('me', 'p1', 'fire')
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    await layer.likes.react('me', 'p1', 'wow')
    server.use(...signedInAs())
    await layer.session.signIn('o@x.test', 'password1')
    put.release()
    await first
    await settle()
    expect(calls()).toEqual(['PUT fire'])
    expect(reactionOf()).toBeUndefined()
    expect(queryClient.getQueryData(keys.post('p1'))).toBeUndefined()
  })

  it('a refusal after the change rolls back nothing', async () => {
    const put = gated('put', () => failure(500, 'server_error'))
    server.use(put.handler)
    seedPost(null)
    const first = layer.likes.react('me', 'p1', 'fire').catch((error: unknown) => error)
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    server.use(...signedInAs())
    await layer.session.signIn('o@x.test', 'password1')
    put.release()
    expect(await first).toMatchObject({ code: 'server' })
    expect(reactionOf()).toBeUndefined()
  })

  it('a stale session guard: expire() ends the chain too', async () => {
    const put = gated('put', (body) => liked(body!.reaction!, 3))
    server.use(put.handler)
    seedPost(null)
    const first = layer.likes.react('me', 'p1', 'fire')
    await vi.waitFor(() => expect(put.arrived()).toBe(1))
    await layer.likes.react('me', 'p1', 'wow')
    ;(layer.session as HttpSession).expire()
    put.release()
    await first
    await settle()
    expect(calls()).toEqual(['PUT fire'])
  })
})

describe('reads', () => {
  it.each([
    [{ liked: true, reaction: 'fire' }, 'fire'],
    [{ liked: true }, 'like'],
    [{ liked: false }, null],
  ])('myReaction reads %j as %s', async (answer, expected) => {
    server.use(http.get(LIKE, () => data(answer as never)))
    expect(await layer.likes.myReaction('me', 'p1')).toBe(expected)
  })

  it('hasLiked is true for any reaction', async () => {
    server.use(http.get(LIKE, () => data({ liked: true, reaction: 'fire' })))
    expect(await layer.likes.hasLiked('me', 'p1')).toBe(true)
  })

  it('likers returns the wire answer with the reactions and the counts', async () => {
    server.use(
      http.get('*/api/data/posts/p1/likers', () =>
        data({ items: [{ user: OTHER, reaction: 'fire' }], counts: { fire: 1, like: 4 } } as never),
      ),
    )
    expect(await layer.likes.likers('p1')).toEqual({ items: [{ user: OTHER, reaction: 'fire' }], counts: { fire: 1, like: 4 } })
  })

  it('likers refuses an unknown reaction or a count that is not a number', async () => {
    server.use(http.get('*/api/data/posts/p1/likers', () => data({ items: [{ user: OTHER, reaction: 'love' }], counts: {} } as never)))
    await expect(layer.likes.likers('p1')).rejects.toBeDefined()
    server.use(http.get('*/api/data/posts/p1/likers', () => data({ items: [], counts: { fire: 'x' } } as never)))
    await expect(layer.likes.likers('p1')).rejects.toBeDefined()
    server.use(http.get('*/api/data/posts/p1/likers', () => data({ items: [], counts: { love: 1 } } as never)))
    await expect(layer.likes.likers('p1')).rejects.toBeDefined()
  })
})

describe('feeds seed the reaction cache', () => {
  it('from likedIds and reactionOf: a plain like, another reaction, none', async () => {
    server.use(
      http.get('*/api/data/feed', () =>
        data(page([post('p1'), post('p2'), post('p3')], { likedIds: ['p1', 'p2'], reactionOf: { p1: 'fire' } }) as never),
      ),
    )
    await layer.posts.feed('me', { tab: 'everyone', filter: 'all', limit: 10 })
    expect(queryClient.getQueryData(keys.hasLiked('p1'))).toBe('fire')
    expect(queryClient.getQueryData(keys.hasLiked('p2'))).toBe('like')
    expect(queryClient.getQueryData(keys.hasLiked('p3'))).toBeNull()
  })

  it('a post read seeds a reaction other than like, and leaves the rest to the like read', async () => {
    server.use(
      http.get('*/api/data/posts/p1', () => data({ ...post('p1', { likeCount: 1 }), latestLiker: {}, reactionOf: { p1: 'wow' } } as never)),
      http.get('*/api/data/posts/p2', () => data({ ...post('p2'), latestLiker: {}, reactionOf: {} } as never)),
    )
    await layer.posts.get('p1')
    await layer.posts.get('p2')
    expect(queryClient.getQueryData(keys.hasLiked('p1'))).toBe('wow')
    expect(queryClient.getQueryData(keys.hasLiked('p2'))).toBeUndefined()
  })

  it('a feed read does not overwrite a reaction chosen while it was on its way', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get('*/api/data/feed', async () => {
        await gate
        return data(page([post('p1')], { likedIds: [] }) as never)
      }),
      http.put(LIKE, () => liked('fire', 1)),
    )
    seedPost(null, 0)
    const read = layer.posts.feed('me', { tab: 'everyone', filter: 'all', limit: 10 })
    await layer.likes.react('me', 'p1', 'fire')
    release()
    await read
    expect(reactionOf()).toBe('fire')
  })
})
