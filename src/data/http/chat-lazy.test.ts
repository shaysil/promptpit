// The chat repository is loaded by the first call that needs it (chat-lazy.ts, SPEC §10.2); the synchronous members work before.
import { QueryClient, onlineManager } from '@tanstack/react-query'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatRepo, DataLayer } from '../repos'
import { createLazyChat } from './chat-lazy'
import type { HttpContext } from './context'
import { createHttpDataLayer } from './layer'
import { ME, data, server, sessionHandlers } from './test-server'

const CLIENT = '01J0000000000000000000000A'

let layer: DataLayer

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(async () => {
  layer = createHttpDataLayer({ queryClient: new QueryClient(), demoEnabled: false })
  server.use(...sessionHandlers())
  await layer.session.current()
})
afterEach(() => {
  server.resetHandlers()
  onlineManager.setOnline(true)
  localStorage.clear()
})

describe('before the chat code is loaded', () => {
  it('has nothing pending, keeps listeners and ignores discard and typing', () => {
    const fn = vi.fn()
    const off = layer.chat.onPendingChange(fn)
    expect(layer.chat.pendingSends()).toEqual([])
    expect(layer.chat.pendingSends()).toBe(layer.chat.pendingSends())
    expect(() => layer.chat.discard(CLIENT)).not.toThrow()
    expect(() => layer.chat.typing('c1')).not.toThrow()
    off()
    expect(fn).not.toHaveBeenCalled()
  })

  it('tells a listener added before the first send when a send waits, and not after it left', async () => {
    onlineManager.setOnline(false)
    const early = vi.fn()
    const left = vi.fn()
    layer.chat.onPendingChange(early)
    layer.chat.onPendingChange(left)()
    server.use(http.post('*/api/data/conversations/:id/messages', () => data({ id: 'm1', conversationId: 'c1', authorId: ME.id, clientId: CLIENT, images: [], createdAt: '2026-01-01T00:00:00.000Z' } as never)))
    const done = layer.chat.send({ conversationId: 'c1' }, { body: 'hi', clientId: CLIENT })
    await vi.waitFor(() => expect(early).toHaveBeenCalled())
    expect(left).not.toHaveBeenCalled()
    expect(layer.chat.pendingSends()).toMatchObject([{ clientId: CLIENT, status: 'sending' }])
    layer.chat.discard(CLIENT)
    expect(layer.chat.pendingSends()).toEqual([])
    await expect(done).rejects.toBeDefined()
  })
})

describe('a chunk that fails to load', () => {
  let epoch = 0
  const context = { queryClient: new QueryClient(), session: { epoch: () => epoch } } as unknown as HttpContext
  const deps = { drafts: {} } as never
  const fakeChat = (extra: Partial<ChatRepo> = {}) => ({ unreadCount: vi.fn(async () => 3), ...extra }) as unknown as ChatRepo
  const moduleOf = (chat: ChatRepo) => ({ createChat: () => chat }) as unknown as typeof import('./chat')

  it('rejects "server" online and "offline" offline, and the next call tries again', async () => {
    const chat = fakeChat()
    const importChat = vi
      .fn<() => Promise<typeof import('./chat')>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
      .mockResolvedValue(moduleOf(chat))
    const lazy = createLazyChat(context, deps, importChat)
    await expect(lazy.unreadCount()).rejects.toMatchObject({ name: 'DataError', code: 'server' })
    onlineManager.setOnline(false)
    await expect(lazy.unreadCount()).rejects.toMatchObject({ name: 'DataError', code: 'offline' })
    onlineManager.setOnline(true)
    await expect(lazy.unreadCount()).resolves.toBe(3)
    await expect(lazy.unreadCount()).resolves.toBe(3)
    expect(importChat).toHaveBeenCalledTimes(3)
  })

  it('rejects "unauthenticated" when the session changed while the chunk was loading, and runs a call made under the new one', async () => {
    const chat = fakeChat()
    let finish: (value: typeof import('./chat')) => void = () => undefined
    const lazy = createLazyChat(context, deps, () => new Promise((resolve) => (finish = resolve)))
    const call = lazy.unreadCount()
    epoch += 1
    finish(moduleOf(chat))
    await expect(call).rejects.toMatchObject({ name: 'DataError', code: 'unauthenticated' })
    expect(chat.unreadCount).not.toHaveBeenCalled()
    await expect(lazy.unreadCount()).resolves.toBe(3)
  })

  it('an early listener that leaves after the load leaves the real queue too', async () => {
    const off = vi.fn()
    const chat = fakeChat({ onPendingChange: vi.fn(() => off) })
    const lazy = createLazyChat(context, deps, async () => moduleOf(chat))
    const fn = vi.fn()
    const leave = lazy.onPendingChange(fn)
    await lazy.unreadCount()
    expect(chat.onPendingChange).toHaveBeenCalledWith(fn)
    leave()
    expect(off).toHaveBeenCalledOnce()
  })
})
