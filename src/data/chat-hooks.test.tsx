// The chat read hooks (PLAN RC.12): what each gives in each state, and how `useMessages` joins the send queue and the cache.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { http } from 'msw/http'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ConversationRowWire, ConversationWire, MessageWire } from '@shared/chat-api.ts'
import { useChatUnread, useOnlineFriends, usePendingSends } from './hooks'
import { useConversation, useConversations, useDirectWith, useMessages, usePrivacy, useTyping } from './chat-hooks'
import { keys } from './http/keys'
import { createHttpDataLayer } from './http/layer'
import { OTHER, ME, data, failure, record, server, sessionHandlers } from './http/test-server'
import { DataProvider } from './provider'
import type { MessagesCache } from './realtime'
import type { DataLayer } from './repos'

const C1 = 'c1'
const K1 = '01J0000000000000000000000A'
const K2 = '01J0000000000000000000000B'

const msg = (n: number, extra: Partial<MessageWire> = {}): MessageWire => ({
  id: `m${String(n).padStart(3, '0')}`,
  conversationId: C1,
  authorId: 'u2',
  clientId: `k${n}`,
  body: `body ${n}`,
  images: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...extra,
})
const row = (id: string): ConversationRowWire => ({
  id,
  kind: 'direct',
  other: OTHER,
  avatars: [OTHER],
  preview: { key: 'chat.preview.text', text: 'hi' },
  unread: 0,
  muted: false,
})
const conversation = (id = C1): ConversationWire => ({
  ...row(id),
  members: [{ userId: 'me', user: ME, role: 'owner', active: true, blocked: false }],
  myRole: 'owner',
})

let queryClient: QueryClient
let layer: DataLayer

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  queryClient = new QueryClient()
  layer = createHttpDataLayer({ queryClient })
  server.use(...sessionHandlers())
  record()
})
afterEach(() => {
  queryClient.clear()
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <DataProvider layer={layer}>{children}</DataProvider>
  </QueryClientProvider>
)
const render = <T,>(hook: () => T) => renderHook(hook, { wrapper })
const wire = (value: unknown) => data(value as never)

describe('useConversations', () => {
  it('pages by cursor and keeps each conversation once', async () => {
    server.use(
      http.get('*/api/data/conversations', ({ request }) =>
        new URL(request.url).searchParams.get('cursor') === 'n1'
          ? wire({ items: [row('c2'), row('c3')] })
          : wire({ items: [row('c1'), row('c2')], nextCursor: 'n1' }),
      ),
    )
    const { result } = render(() => useConversations())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.data?.map((c) => c.id)).toEqual(['c1', 'c2'])
    expect(result.current.hasMore).toBe(true)
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.data?.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']))
    expect(result.current.hasMore).toBe(false)
  })

  it('is offline with no data when offline', async () => {
    server.use(http.get('*/api/data/conversations', () => wire({ items: [row('c1')] })))
    const { result } = render(() => useConversations())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => onlineManager.setOnline(false))
    expect(result.current).toMatchObject({ status: 'offline', data: undefined })
  })
})

describe('the small reads', () => {
  it('useChatUnread is the count, and 0 until it is read', async () => {
    server.use(http.get('*/api/data/conversations/unread', () => data({ count: 4 })))
    const { result } = render(() => useChatUnread())
    expect(result.current).toBe(0)
    await waitFor(() => expect(result.current).toBe(4))
  })

  it('useConversation reads one, and a conversation that is not visible is an error with no data', async () => {
    server.use(http.get('*/api/data/conversations/:id', ({ params }) => (params.id === 'c1' ? wire(conversation()) : failure(404, 'not_found'))))
    const ok = render(() => useConversation('c1'))
    await waitFor(() => expect(ok.result.current.status).toBe('ready'))
    const missing = render(() => useConversation('nope'))
    await waitFor(() => expect(missing.result.current.status).toBe('error'))
    expect(missing.result.current.error?.code).toBe('not_found')
  })

  it('useConversation and useDirectWith ask nothing without an id', async () => {
    const seen = record()
    const { result } = render(() => ({ one: useConversation(undefined), direct: useDirectWith(undefined) }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(result.current.one.status).toBe('loading')
    expect(result.current.direct.status).toBe('loading')
    expect(seen.filter((s) => s.path.startsWith('/api/data/conversations'))).toEqual([])
  })

  it('useDirectWith gives the conversation, or null when there is none', async () => {
    server.use(http.get('*/api/data/conversations/direct', ({ request }) => (new URL(request.url).searchParams.get('userId') === 'u2' ? wire(conversation()) : wire(null))))
    const yes = render(() => useDirectWith('u2'))
    const no = render(() => useDirectWith('u3'))
    await waitFor(() => expect(yes.result.current.data?.id).toBe('c1'))
    await waitFor(() => expect(no.result.current.status).toBe('ready'))
    expect(no.result.current.data).toBeNull()
  })

  it('useOnlineFriends and usePrivacy read their routes', async () => {
    server.use(
      http.get('*/api/data/presence', () => data({ online: ['u2'] })),
      http.get('*/api/data/prefs/privacy', () => data({ showOnline: false })),
    )
    const { result } = render(() => ({ online: useOnlineFriends(), privacy: usePrivacy() }))
    await waitFor(() => expect(result.current.online.data).toEqual(['u2']))
    await waitFor(() => expect(result.current.privacy.data).toEqual({ showOnline: false }))
  })

  it('useTyping is an empty list that live events fill, and it never asks the server', async () => {
    const seen = record()
    const { result } = render(() => useTyping(C1))
    expect(result.current).toEqual([])
    act(() => void queryClient.setQueryData(keys.typing(C1), ['u2']))
    await waitFor(() => expect(result.current).toEqual(['u2']))
    act(() => void queryClient.setQueryData(keys.typing(C1), []))
    await waitFor(() => expect(result.current).toEqual([]))
    await act(() => queryClient.invalidateQueries({ queryKey: keys.typing(C1) }))
    expect(seen.filter((s) => s.path.includes('typing'))).toEqual([])
    expect(render(() => useTyping(undefined)).result.current).toEqual([])
  })
})

describe('useMessages', () => {
  const newest = (items: MessageWire[], hasMore = false) => http.get('*/api/data/conversations/:id/messages', ({ request }) => {
    const url = new URL(request.url)
    return wire(url.searchParams.has('before') ? { items: [msg(1), msg(2)], hasMore: false } : { items, hasMore })
  })

  it('gives the newest page oldest first, and loadOlder puts the earlier page in front', async () => {
    server.use(newest([msg(3), msg(4)], true))
    const { result } = render(() => useMessages(C1))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.data?.map((m) => m.id)).toEqual(['m003', 'm004'])
    expect(result.current.hasMore).toBe(true)
    act(() => result.current.loadOlder())
    await waitFor(() => expect(result.current.data?.map((m) => m.id)).toEqual(['m001', 'm002', 'm003', 'm004']))
    expect(result.current.hasMore).toBe(false)
    expect(result.current.loadOlderError).toBe(false)
  })

  it('loadOlder that fails says so, and a second try works', async () => {
    let fail = true
    server.use(
      http.get('*/api/data/conversations/:id/messages', ({ request }) => {
        if (new URL(request.url).searchParams.has('before')) return fail ? failure(500, 'server') : wire({ items: [msg(1)], hasMore: false })
        return wire({ items: [msg(3)], hasMore: true })
      }),
    )
    const { result } = render(() => useMessages(C1))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.loadOlder())
    await waitFor(() => expect(result.current.loadOlderError).toBe(true))
    fail = false
    act(() => result.current.loadOlder())
    await waitFor(() => expect(result.current.data).toHaveLength(2))
    expect(result.current.loadOlderError).toBe(false)
  })

  it('waits with no request without an id', async () => {
    const seen = record()
    const { result } = render(() => useMessages(undefined))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(result.current.status).toBe('loading')
    expect(result.current.pending).toEqual([])
    expect(seen.filter((s) => s.path.includes('/messages'))).toEqual([])
  })

  it('reading the newest page again keeps the older pages loaded when the pages meet, and drops them when a gap would open', async () => {
    let page: MessageWire[] = [msg(3), msg(4)]
    server.use(http.get('*/api/data/conversations/:id/messages', () => wire({ items: page, hasMore: true })))
    const { result } = render(() => useMessages(C1))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => void queryClient.setQueryData<MessagesCache>(keys.messages(C1), { items: [msg(1), msg(2), msg(3), msg(4)], hasMore: false }))
    page = [msg(3), msg(4, { editedAt: '2026-01-02T00:00:00.000Z' }), msg(5)]
    await act(() => queryClient.invalidateQueries({ queryKey: keys.messages(C1) }))
    await waitFor(() => expect(result.current.data?.map((m) => m.id)).toEqual(['m001', 'm002', 'm003', 'm004', 'm005']))
    expect(result.current.data?.[3]?.editedAt).toBeDefined()
    expect(result.current.hasMore).toBe(false) // what the cache knew about the older end

    page = [msg(40), msg(41)] // 36 messages came while nobody looked: no overlap
    await act(() => queryClient.invalidateQueries({ queryKey: keys.messages(C1) }))
    await waitFor(() => expect(result.current.data?.map((m) => m.id)).toEqual(['m040', 'm041']))
    expect(result.current.hasMore).toBe(true)
  })

  describe('a read that is out', () => {
    /** The newest page is held until `release`; reads before a cursor answer at once. */
    function gated(page: MessageWire[], hasMore: boolean) {
      let release!: () => void
      let held = false
      server.use(
        http.get('*/api/data/conversations/:id/messages', async ({ request }) => {
          if (new URL(request.url).searchParams.has('before')) return wire({ items: [msg(1), msg(2)], hasMore: false })
          if (held) await new Promise<void>((resolve) => (release = resolve))
          return wire({ items: page, hasMore })
        }),
      )
      return { hold: () => void (held = true), release: () => release() }
    }
    const refetch = () => queryClient.invalidateQueries({ queryKey: keys.messages(C1) })

    it('keeps a live message that arrived meanwhile', async () => {
      const gate = gated([msg(3), msg(4)], true)
      const { result } = render(() => useMessages(C1))
      await waitFor(() => expect(result.current.status).toBe('ready'))
      gate.hold()
      const reading = act(() => refetch())
      await new Promise((resolve) => setTimeout(resolve, 30))
      act(() => void queryClient.setQueryData<MessagesCache>(keys.messages(C1), (c) => c && { ...c, items: [...c.items, msg(5)] })) // message.new
      gate.release()
      await reading
      await waitFor(() => expect(result.current.data?.map((m) => m.id)).toEqual(['m003', 'm004', 'm005']))
    })

    it('keeps a message a send put in (the delivered merge) meanwhile, even with no overlap to the page', async () => {
      const gate = gated([msg(3), msg(4)], true)
      const { result } = render(() => useMessages(C1))
      await waitFor(() => expect(result.current.status).toBe('ready'))
      act(() => void queryClient.setQueryData<MessagesCache>(keys.messages(C1), { items: [msg(1)], hasMore: true })) // an old cache: no shared message
      gate.hold()
      const reading = act(() => refetch())
      await new Promise((resolve) => setTimeout(resolve, 30))
      act(() => void queryClient.setQueryData<MessagesCache>(keys.messages(C1), (c) => c && { ...c, items: [...c.items, msg(9, { clientId: K1 })] }))
      gate.release()
      await reading
      await waitFor(() => expect(result.current.data?.map((m) => m.id)).toEqual(['m003', 'm004', 'm009']))
    })

    it('keeps the page of older messages that loadOlder added meanwhile', async () => {
      const gate = gated([msg(3), msg(4)], true)
      const { result } = render(() => useMessages(C1))
      await waitFor(() => expect(result.current.status).toBe('ready'))
      gate.hold()
      const reading = act(() => refetch())
      await new Promise((resolve) => setTimeout(resolve, 30))
      act(() => result.current.loadOlder())
      await waitFor(() => expect(queryClient.getQueryData<MessagesCache>(keys.messages(C1))!.items).toHaveLength(4))
      gate.release()
      await reading
      await waitFor(() => expect(result.current.data?.map((m) => m.id)).toEqual(['m001', 'm002', 'm003', 'm004']))
    })
  })

  describe('with queued sends', () => {
    it('offline, the cached messages stay in data with the sending ones after them', async () => {
      server.use(newest([msg(3)]), http.post('*/api/data/conversations/:id/messages', () => failure(500, 'server')))
      await layer.session.current()
      const { result } = render(() => useMessages(C1))
      await waitFor(() => expect(result.current.status).toBe('ready'))
      onlineManager.setOnline(false)
      void layer.chat.send({ conversationId: C1 }, { body: 'queued', clientId: K1, sharedPostId: 'p1' }).catch(() => {})
      await waitFor(() => expect(result.current.pending).toHaveLength(1))
      expect(result.current.status).toBe('offline')
      expect(result.current.data?.map((m) => m.clientId)).toEqual(['k3', K1])
      expect(result.current.pending[0]).toMatchObject({ pendingSharedPostId: 'p1' })
      layer.chat.discard(K1)
    })

    it('a direct thread with no conversation yet shows its sends by the other person', async () => {
      await layer.session.current()
      const { result } = render(() => ({ mine: useMessages(undefined, { withUser: 'u2' }), other: useMessages(undefined, { withUser: 'u3' }), none: useMessages(undefined) }))
      onlineManager.setOnline(false)
      void layer.chat.send({ userId: 'u2' }, { body: 'first', clientId: K1 }).catch(() => {})
      await waitFor(() => expect(result.current.mine.pending).toHaveLength(1))
      expect(result.current.mine.pending[0]).toMatchObject({ clientId: K1, body: 'first', pending: 'sending' })
      expect(result.current.other.pending).toEqual([])
      expect(result.current.none.pending).toEqual([])
      layer.chat.discard(K1)
    })

    it('shows this thread\'s sending messages after the stored ones, also while the thread cannot be read (offline)', async () => {
      server.use(newest([msg(3)]), http.post('*/api/data/conversations/:id/messages', () => failure(500, 'server')))
      await layer.session.current()
      const { result } = render(() => ({ thread: useMessages(C1), other: useMessages('c2') }))
      await waitFor(() => expect(result.current.thread.status).toBe('ready'))
      onlineManager.setOnline(false)
      void layer.chat.send({ conversationId: C1 }, { body: 'queued', clientId: K1 }).catch(() => {})
      void layer.chat.send({ conversationId: 'c2' }, { body: 'elsewhere', clientId: K2 }).catch(() => {})
      await waitFor(() => expect(result.current.thread.pending).toHaveLength(1))
      expect(result.current.thread.status).toBe('offline')
      expect(result.current.thread.pending[0]).toMatchObject({ id: K1, clientId: K1, body: 'queued', authorId: 'me', pending: 'sending', conversationId: C1 })
      expect(result.current.other.pending.map((m) => m.clientId)).toEqual([K2])

      act(() => onlineManager.setOnline(true))
      await waitFor(() => expect(result.current.thread.status).toBe('ready'))
      expect(result.current.thread.data?.map((m) => [m.clientId, m.pending])).toEqual([['k3', undefined], [K1, 'sending']])
      layer.chat.discard(K1)
      layer.chat.discard(K2)
    })

    it('a stored message replaces its queued copy by clientId, so it shows once', async () => {
      const stored = [msg(3)]
      server.use(
        http.get('*/api/data/conversations/:id/messages', () => wire({ items: stored, hasMore: false })),
        http.post('*/api/data/conversations/:id/messages', () => {
          stored.push(msg(4, { clientId: K1, authorId: 'me' }))
          return wire(stored[1])
        }),
      )
      await layer.session.current()
      const { result } = render(() => useMessages(C1))
      await waitFor(() => expect(result.current.status).toBe('ready'))
      onlineManager.setOnline(false)
      void layer.chat.send({ conversationId: C1 }, { body: 'queued', clientId: K1 }).catch(() => {})
      await waitFor(() => expect(result.current.pending).toHaveLength(1))
      // The socket's echo reaches the cache before the post answers.
      act(() => void queryClient.setQueryData<MessagesCache>(keys.messages(C1), { items: [msg(3), msg(4, { clientId: K1, authorId: 'me' })], hasMore: false }))
      act(() => onlineManager.setOnline(true))
      await waitFor(() => expect(result.current.data?.filter((m) => m.clientId === K1)).toHaveLength(1))
      expect(result.current.data?.find((m) => m.clientId === K1)?.pending).toBeUndefined()
    })

    it('a failed send shows as failed', async () => {
      server.use(newest([msg(3)]), http.post('*/api/data/conversations/:id/messages', () => failure(403, 'forbidden', 'not_member')))
      await layer.session.current()
      const { result } = render(() => useMessages(C1))
      await waitFor(() => expect(result.current.status).toBe('ready'))
      await act(() => layer.chat.send({ conversationId: C1 }, { body: 'x', clientId: K1 }).catch(() => {}))
      expect(result.current.pending).toMatchObject([{ clientId: K1, pending: 'failed' }])
    })
  })
})

describe('usePendingSends', () => {
  it('lists the queued sends and follows the queue', async () => {
    await layer.session.current()
    const { result } = render(() => usePendingSends())
    expect(result.current).toEqual([])
    onlineManager.setOnline(false)
    void layer.chat.send({ userId: 'u2' }, { body: 'hello', clientId: K1 }).catch(() => {})
    await waitFor(() => expect(result.current).toHaveLength(1))
    expect(result.current[0]).toMatchObject({ clientId: K1, target: { userId: 'u2' }, status: 'sending' })
    act(() => layer.chat.discard(K1))
    expect(result.current).toEqual([])
  })
})
