// The chat repository is loaded by the first call that needs it (chat-lazy.ts, SPEC §10.2); the synchronous members work before.
import { QueryClient, onlineManager } from '@tanstack/react-query'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataLayer } from '../repos'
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
