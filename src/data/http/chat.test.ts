// ChatRepo and PresenceRepo over msw (PLAN RC.12): the routes, the send queue wired to the cache and the network, and the drafts
// that follow a first direct message. The queue's own timing is in chat-queue.test.ts.
import { QueryClient, QueryObserver, onlineManager } from '@tanstack/react-query'
import { HttpResponse, delay } from 'msw'
import { http } from 'msw/http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConversationRowWire, ConversationWire, MessageWire } from '@shared/chat-api.ts'
import { DataError } from '@shared/domain/errors.ts'
import type { DataLayer } from '../repos'
import { createRealtime, type MessagesCache, type Realtime, type SocketLike } from '../realtime'
import { keys } from './keys'
import { createHttpDataLayer } from './layer'
import type { HttpSession } from './session'
import { ME, OTHER, data, empty, failure, record, server, sessionHandlers, type Seen } from './test-server'

const C1 = 'c1'
const CLIENT = '01J0000000000000000000000A'
const CLIENT_2 = '01J0000000000000000000000B'
const PREVIEW = { key: 'chat.preview.text', text: 'hi' }

const message = (clientId: string, extra: Partial<MessageWire> = {}): MessageWire => ({
  id: `m-${clientId}`,
  conversationId: C1,
  authorId: 'me',
  clientId,
  body: 'hi',
  images: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...extra,
})
const row = (id = C1): ConversationRowWire => ({ id, kind: 'direct', other: OTHER, avatars: [OTHER], preview: PREVIEW as never, unread: 0, muted: false })
const conversation = (id = C1, extra: Partial<ConversationWire> = {}): ConversationWire => ({
  ...row(id),
  members: [
    { userId: 'me', user: ME, role: 'owner', active: true, blocked: false },
    { userId: 'u2', user: OTHER, role: 'member', active: true, blocked: false },
  ],
  myRole: 'owner',
  ...extra,
})

class FakeSocket implements SocketLike {
  onopen: SocketLike['onopen'] = null
  onmessage: SocketLike['onmessage'] = null
  onclose: SocketLike['onclose'] = null
  onerror: SocketLike['onerror'] = null
  sent: unknown[] = []
  send(text: string) {
    this.sent.push(JSON.parse(text))
  }
  close() {}
}

let queryClient: QueryClient
let layer: DataLayer
let seen: Seen[]
let realtime: Realtime | undefined

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())
beforeEach(async () => {
  queryClient = new QueryClient()
  layer = createHttpDataLayer({ queryClient, demoEnabled: false })
  server.use(...sessionHandlers())
  seen = record()
  await layer.session.current() // a send needs to know who sends, also while offline
})
afterEach(() => {
  realtime?.stop()
  realtime = undefined
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
  localStorage.clear()
})

/** Requests other than the ones that only learn who is signed in. */
const sent = () => seen.filter((s) => s.path !== '/api/auth/get-session' && s.path !== '/api/data/me')
const posts = () => sent().filter((s) => s.method === 'POST')

/** A live socket for the layer's query client, opened. */
function openSocket() {
  const socket = new FakeSocket()
  realtime = createRealtime({ queryClient, url: 'ws://localhost/api/ws', me: 'me', socket: () => socket, random: () => 0.5 })
  realtime.start()
  socket.onopen?.({})
  return socket
}

/** Lets the pending promises and the caches settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('routes', () => {
  it.each([
    ['list', (l: DataLayer) => l.chat.list(), 'GET', '/api/data/conversations', () => data({ items: [row()] })],
    ['list with a cursor', (l: DataLayer) => l.chat.list('abc'), 'GET', '/api/data/conversations?cursor=abc', () => data({ items: [row()], nextCursor: 'n' })],
    ['get', (l: DataLayer) => l.chat.get(C1), 'GET', '/api/data/conversations/c1', () => data(conversation() as never)],
    ['directWith', (l: DataLayer) => l.chat.directWith('u2'), 'GET', '/api/data/conversations/direct?userId=u2', () => data(conversation() as never)],
    ['messages', (l: DataLayer) => l.chat.messages(C1), 'GET', '/api/data/conversations/c1/messages', () => data({ items: [message(CLIENT)], hasMore: false })],
    ['messages before', (l: DataLayer) => l.chat.messages(C1, { before: 'm9' }), 'GET', '/api/data/conversations/c1/messages?before=m9', () => data({ items: [], hasMore: false })],
    ['messages after', (l: DataLayer) => l.chat.messages(C1, { after: 'm9' }), 'GET', '/api/data/conversations/c1/messages?after=m9', () => data({ items: [], hasMore: false })],
  ])('%s', async (_name, run, method, path, reply) => {
    server.use(http.get(`*${path.split('?')[0]}`, reply))
    await run(layer)
    expect(sent().map((s) => [s.method, s.path])).toEqual([[method, path]])
  })

  it('unreadCount gives the number', async () => {
    server.use(http.get('*/api/data/conversations/unread', () => data({ count: 3 })))
    expect(await layer.chat.unreadCount()).toBe(3)
  })

  it('directWith gives null when there is no conversation', async () => {
    server.use(http.get('*/api/data/conversations/direct', () => data(null)))
    expect(await layer.chat.directWith('u2')).toBeNull()
  })

  it('list leaves nextCursor out on the last page and keeps it when there is one', async () => {
    server.use(http.get('*/api/data/conversations', ({ request }) => data(new URL(request.url).searchParams.has('cursor') ? { items: [] } : { items: [row()], nextCursor: 'n1' })))
    expect(await layer.chat.list()).toMatchObject({ nextCursor: 'n1' })
    expect(await layer.chat.list('n1')).toEqual({ items: [] })
  })

  it('a conversation the person cannot see rejects not_found', async () => {
    server.use(http.get('*/api/data/conversations/:id', () => failure(404, 'not_found')))
    await expect(layer.chat.get('x')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('a reply that does not fit is a server error', async () => {
    server.use(http.get('*/api/data/conversations/unread', () => data({ count: 'many' })))
    await expect(layer.chat.unreadCount()).rejects.toMatchObject({ code: 'server' })
  })

  it('edit sends the patch and puts the message into the cached thread; "" removes the text', async () => {
    const cache: MessagesCache = { items: [message(CLIENT), message(CLIENT_2)], hasMore: false }
    queryClient.setQueryData(keys.messages(C1), cache)
    server.use(http.patch('*/api/data/messages/:id', () => data(message(CLIENT, { body: undefined, code: { text: 'x' }, editedAt: '2026-01-01T00:01:00.000Z' }) as never)))
    const edited = await layer.chat.edit(`m-${CLIENT}`, { body: '' })
    expect(sent()[0]).toMatchObject({ method: 'PATCH', path: `/api/data/messages/m-${CLIENT}`, body: { body: '' } })
    expect(edited.editedAt).toBeDefined()
    expect(queryClient.getQueryData<MessagesCache>(keys.messages(C1))!.items.map((m) => m.editedAt !== undefined)).toEqual([true, false])
  })

  it('remove deletes and reads the open threads and lists again', async () => {
    server.use(http.delete('*/api/data/messages/:id', empty))
    queryClient.setQueryData(keys.messages(C1), { items: [message(CLIENT)], hasMore: false })
    await layer.chat.remove('m1')
    expect(sent()[0]).toMatchObject({ method: 'DELETE', path: '/api/data/messages/m1' })
    expect(queryClient.getQueryState(keys.messages(C1))?.isInvalidated).toBe(true)
  })

  it('markRead puts the message id', async () => {
    server.use(http.put('*/api/data/conversations/:id/read', empty))
    await layer.chat.markRead(C1, 'm5')
    await settle()
    expect(sent()[0]).toMatchObject({ method: 'PUT', path: '/api/data/conversations/c1/read', body: { messageId: 'm5' } })
  })

  it('group changes send their bodies and cache the conversation they answer with', async () => {
    const group = conversation('g1', { kind: 'group', name: 'Team' })
    server.use(
      http.post('*/api/data/conversations', () => data(group as never, 201)),
      http.patch('*/api/data/conversations/:id', () => data({ ...group, name: 'Crew' } as never)),
      http.post('*/api/data/conversations/:id/members', () => data(group as never)),
      http.delete('*/api/data/conversations/:id/members/:userId', empty),
      http.put('*/api/data/conversations/:id/mute', empty),
      http.delete('*/api/data/conversations/:id/mute', empty),
    )
    expect(await layer.chat.createGroup('Team', ['a', 'b'])).toMatchObject({ id: 'g1' })
    expect((await layer.chat.rename('g1', 'Crew')).name).toBe('Crew')
    expect(queryClient.getQueryData<ConversationWire>(keys.conversation('g1'))?.name).toBe('Crew')
    await layer.chat.addMember('g1', 'c')
    await layer.chat.removeMember('g1', 'c')
    await layer.chat.mute('g1', true)
    await layer.chat.mute('g1', false)
    expect(sent().map((s) => [s.method, s.path, s.body])).toEqual([
      ['POST', '/api/data/conversations', { name: 'Team', memberIds: ['a', 'b'] }],
      ['PATCH', '/api/data/conversations/g1', { name: 'Crew' }],
      ['POST', '/api/data/conversations/g1/members', { userId: 'c' }],
      ['DELETE', '/api/data/conversations/g1/members/c', undefined],
      ['PUT', '/api/data/conversations/g1/mute', undefined],
      ['DELETE', '/api/data/conversations/g1/mute', undefined],
    ])
  })

  it('edits, deletes, reads and group changes are refused offline, with no request', async () => {
    onlineManager.setOnline(false)
    const runs: Array<() => Promise<unknown>> = [
      () => layer.chat.edit('m1', { body: 'x' }),
      () => layer.chat.remove('m1'),
      () => layer.chat.markRead(C1, 'm1'),
      () => layer.chat.createGroup('T', ['a', 'b']),
      () => layer.chat.rename(C1, 'T'),
      () => layer.chat.addMember(C1, 'a'),
      () => layer.chat.removeMember(C1, 'a'),
      () => layer.chat.mute(C1, true),
    ]
    for (const run of runs) await expect(run()).rejects.toMatchObject({ code: 'offline' })
    expect(sent()).toEqual([])
  })

  it('a former member is refused sending with forbidden/not_member, and the failure stays listed', async () => {
    server.use(http.post('*/api/data/conversations/:id/messages', () => failure(403, 'forbidden', 'not_member')))
    await expect(layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT })).rejects.toMatchObject({ code: 'forbidden', reason: 'not_member' })
    expect(layer.chat.pendingSends()).toMatchObject([{ clientId: CLIENT, status: 'failed', error: { code: 'forbidden' } }])
    expect(posts()).toHaveLength(1) // a refusal is final: nothing tries again
  })
})

describe('send', () => {
  it('posts to the conversation with the client id, the parts and image ids only, and resolves with the stored message', async () => {
    server.use(http.post('*/api/data/conversations/:id/messages', () => data(message(CLIENT) as never)))
    const result = await layer.chat.send(
      { conversationId: C1 },
      {
        clientId: CLIENT,
        body: 'hi',
        code: { text: 'x', label: 'js' },
        images: [{ mediaId: 'img1', width: 10, height: 20, mime: 'image/webp' }],
        sharedPostId: 'p1',
      },
    )
    expect(result).toMatchObject({ conversationId: C1, message: { id: `m-${CLIENT}` } })
    expect(posts()).toEqual([
      {
        method: 'POST',
        path: '/api/data/conversations/c1/messages',
        body: { clientId: CLIENT, body: 'hi', code: { text: 'x', label: 'js' }, images: [{ mediaId: 'img1' }], sharedPostId: 'p1' },
      },
    ])
    expect(layer.chat.pendingSends()).toEqual([])
  })

  it('makes a ULID client id when the caller gives none', async () => {
    server.use(http.post('*/api/data/conversations/:id/messages', async ({ request }) => data(message(((await request.json()) as { clientId: string }).clientId) as never)))
    await layer.chat.send({ conversationId: C1 }, { body: 'hi' })
    expect((posts()[0]!.body as { clientId: string }).clientId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  })

  it('offline then back online: exactly one post, same client id, and the message is listed as sending meanwhile', async () => {
    server.use(http.post('*/api/data/conversations/:id/messages', () => data(message(CLIENT) as never)))
    onlineManager.setOnline(false)
    const done = layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT })
    await settle()
    expect(layer.chat.pendingSends()).toMatchObject([{ clientId: CLIENT, status: 'sending' }])
    expect(posts()).toEqual([])
    onlineManager.setOnline(true)
    await expect(done).resolves.toMatchObject({ message: { clientId: CLIENT } })
    expect(posts()).toHaveLength(1)
    expect(layer.chat.pendingSends()).toEqual([])
  })

  it('a racing Retry and the reconnect post once, and there is one item', async () => {
    let release!: () => void
    server.use(
      http.post('*/api/data/conversations/:id/messages', async () => {
        await new Promise<void>((resolve) => (release = resolve))
        return data(message(CLIENT) as never)
      }),
    )
    const socket = openSocket()
    onlineManager.setOnline(false)
    const done = layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT })
    await settle()
    onlineManager.setOnline(true) // the online event ...
    socket.onopen?.({}) // ... the socket opening ...
    const retried = layer.chat.retry(CLIENT) // ... and the person pressing Retry
    const again = layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT }) // the same send, made once more
    await settle()
    expect(layer.chat.pendingSends()).toHaveLength(1)
    expect(posts()).toHaveLength(1)
    release()
    const results = await Promise.all([done, retried, again])
    expect(new Set(results.map((r) => r.message.id)).size).toBe(1)
    expect(posts()).toHaveLength(1)
    expect(layer.chat.pendingSends()).toEqual([])
  })

  it('retries a server error with the same client id, and the retry that hits an existing message is the same message', async () => {
    let tries = 0
    server.use(http.post('*/api/data/conversations/:id/messages', () => (++tries === 1 ? failure(500, 'server') : data(message(CLIENT) as never))))
    const done = layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT })
    await settle()
    expect(layer.chat.pendingSends()[0]!.status).toBe('sending')
    onlineManager.setOnline(false)
    onlineManager.setOnline(true) // any online event tries again at once
    await expect(done).resolves.toMatchObject({ message: { clientId: CLIENT } })
    expect(posts().map((p) => (p.body as { clientId: string }).clientId)).toEqual([CLIENT, CLIENT])
  })

  it('a refused send is failed at once, and Retry posts it again', async () => {
    let refuse = true
    server.use(http.post('*/api/data/conversations/:id/messages', () => (refuse ? failure(409, 'conflict') : data(message(CLIENT) as never))))
    await expect(layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT })).rejects.toMatchObject({ code: 'conflict' })
    expect(layer.chat.pendingSends()[0]).toMatchObject({ status: 'failed' })
    refuse = false
    await expect(layer.chat.retry(CLIENT)).resolves.toMatchObject({ message: { clientId: CLIENT } })
    expect(layer.chat.pendingSends()).toEqual([])
  })

  it('discard drops a failed send, and Retry of it is not_found', async () => {
    server.use(http.post('*/api/data/conversations/:id/messages', () => failure(409, 'conflict')))
    await layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT }).catch(() => {})
    layer.chat.discard(CLIENT)
    expect(layer.chat.pendingSends()).toEqual([])
    await expect(layer.chat.retry(CLIENT)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('tells subscribers when the queue changes', async () => {
    server.use(http.post('*/api/data/conversations/:id/messages', () => data(message(CLIENT) as never)))
    const changed = vi.fn()
    const off = layer.chat.onPendingChange(changed)
    await layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT })
    expect(changed).toHaveBeenCalled()
    off()
  })

  it('queued sends are dropped, not posted, when the person signs out', async () => {
    server.use(
      http.post('*/api/data/conversations/:id/messages', () => data(message(CLIENT) as never)),
      http.post('*/api/auth/sign-out', () => HttpResponse.json({ success: true })),
    )
    onlineManager.setOnline(false)
    const done = layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT }).catch((error: unknown) => error)
    await settle()
    expect(layer.chat.pendingSends()).toHaveLength(1)
    ;(layer.session as HttpSession).expire() // the session ended
    expect(layer.chat.pendingSends()).toEqual([])
    onlineManager.setOnline(true)
    expect(await done).toBeInstanceOf(DataError)
    await settle()
    expect(posts()).toEqual([])
  })

  it('the stored message goes into the open thread when the socket is open, and the thread is read again when it is not', async () => {
    const listing = vi.fn(() => data({ items: [message(CLIENT)], hasMore: false }))
    server.use(
      http.post('*/api/data/conversations/:id/messages', () => data(message(CLIENT, { id: 'm-2' }) as never)),
      http.get('*/api/data/conversations/:id/messages', listing),
    )
    const older = message(CLIENT_2, { id: 'm-1' })
    queryClient.setQueryData<MessagesCache>(keys.messages(C1), { items: [older], hasMore: true })
    // Without a live socket the thread is only marked and read again when shown: nothing put in beside a possible gap.
    await layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT })
    expect(queryClient.getQueryData<MessagesCache>(keys.messages(C1))!.items.map((m) => m.id)).toEqual(['m-1'])
    expect(queryClient.getQueryState(keys.messages(C1))?.isInvalidated).toBe(true)

    queryClient.setQueryData<MessagesCache>(keys.messages(C1), { items: [older], hasMore: true })
    openSocket()
    await layer.chat.send({ conversationId: C1 }, { body: 'again', clientId: CLIENT })
    expect(queryClient.getQueryData<MessagesCache>(keys.messages(C1))!.items.map((m) => m.id)).toEqual(['m-1', 'm-2'])
  })

  it('a delivered message already in the cache by its echo is not doubled', async () => {
    server.use(http.post('*/api/data/conversations/:id/messages', () => data(message(CLIENT, { id: 'm-2' }) as never)))
    queryClient.setQueryData<MessagesCache>(keys.messages(C1), { items: [message(CLIENT, { id: 'm-2' })], hasMore: false })
    openSocket()
    await layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT })
    expect(queryClient.getQueryData<MessagesCache>(keys.messages(C1))!.items).toHaveLength(1)
  })

  it('a post that is slow does not make a second one while it is out', async () => {
    server.use(
      http.post('*/api/data/conversations/:id/messages', async () => {
        await delay(60)
        return data(message(CLIENT) as never)
      }),
    )
    const first = layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT })
    await settle()
    void layer.chat.retry(CLIENT)
    onlineManager.setOnline(false)
    onlineManager.setOnline(true)
    await first
    expect(posts()).toHaveLength(1)
  })
})

describe('the first message of a direct chat', () => {
  const result = { conversationId: 'cNew', message: message(CLIENT, { conversationId: 'cNew' }) }

  it('posts to the direct route with the friend id, and resolves with the conversation it made', async () => {
    server.use(http.post('*/api/data/conversations/direct/messages', () => data(result as never)))
    const done = await layer.chat.send({ userId: 'u2' }, { body: 'hi', clientId: CLIENT })
    expect(done.conversationId).toBe('cNew')
    expect(posts()).toEqual([{ method: 'POST', path: '/api/data/conversations/direct/messages', body: { clientId: CLIENT, userId: 'u2', body: 'hi' } }])
  })

  it('moves the draft of the unsent thread to the new conversation, and reads the direct lookup again', async () => {
    server.use(
      http.post('*/api/data/conversations/direct/messages', () => data(result as never)),
      http.get('*/api/data/conversations/direct', () => data(conversation('cNew') as never)),
    )
    const draft = { body: 'next one', savedAt: '2026-01-01T00:00:00.000Z' }
    queryClient.setQueryData(keys.directWith('u2'), null)
    await layer.drafts.saveChat('me', 'to:u2', draft)
    await layer.chat.send({ userId: 'u2' }, { body: 'hi', clientId: CLIENT })
    expect(await layer.drafts.getChat('me', 'cNew')).toEqual(draft)
    expect(await layer.drafts.getChat('me', 'to:u2')).toBeUndefined()
    expect(queryClient.getQueryState(keys.directWith('u2'))?.isInvalidated).toBe(true)
  })

  it('keeps a draft the new conversation already has, and still clears the unsent thread', async () => {
    server.use(http.post('*/api/data/conversations/direct/messages', () => data(result as never)))
    const mine = { body: 'there already', savedAt: '2026-01-01T00:00:00.000Z' }
    await layer.drafts.saveChat('me', 'cNew', mine)
    await layer.drafts.saveChat('me', 'to:u2', { body: 'unsent', savedAt: '2026-01-01T00:00:00.000Z' })
    await layer.chat.send({ userId: 'u2' }, { body: 'hi', clientId: CLIENT })
    expect(await layer.drafts.getChat('me', 'cNew')).toEqual(mine)
    expect(await layer.drafts.getChat('me', 'to:u2')).toBeUndefined()
  })

  it('leaves other threads and other people\'s drafts alone', async () => {
    server.use(http.post('*/api/data/conversations/direct/messages', () => data(result as never)))
    await layer.drafts.saveChat('me', 'to:u3', { body: 'other thread', savedAt: 'x' })
    await layer.drafts.saveChat('u9', 'to:u2', { body: 'someone else', savedAt: 'x' })
    await layer.chat.send({ userId: 'u2' }, { body: 'hi', clientId: CLIENT })
    expect((await layer.drafts.getChat('me', 'to:u3'))?.body).toBe('other thread')
    expect((await layer.drafts.getChat('u9', 'to:u2'))?.body).toBe('someone else')
  })

  it('offline: the first message waits as a pending send to the friend, and the draft stays until it is delivered', async () => {
    server.use(http.post('*/api/data/conversations/direct/messages', () => data(result as never)))
    await layer.drafts.saveChat('me', 'to:u2', { body: 'unsent', savedAt: 'x' })
    onlineManager.setOnline(false)
    const done = layer.chat.send({ userId: 'u2' }, { body: 'hi', clientId: CLIENT_2 })
    await settle()
    expect(layer.chat.pendingSends()).toMatchObject([{ target: { userId: 'u2' }, status: 'sending' }])
    expect((await layer.drafts.getChat('me', 'to:u2'))?.body).toBe('unsent')
    onlineManager.setOnline(true)
    await done
    expect(await layer.drafts.getChat('me', 'cNew')).toMatchObject({ body: 'unsent' })
  })
})

describe('guards', () => {
  it('a send written under another session epoch is never posted, even when the epoch moved before anyone was told', async () => {
    server.use(http.post('*/api/data/conversations/:id/messages', () => data(message(CLIENT) as never)))
    onlineManager.setOnline(false)
    const done = layer.chat.send({ conversationId: C1 }, { body: 'hi', clientId: CLIENT }).catch((error: unknown) => error)
    await settle()
    await (layer.session as HttpSession).switched().catch(() => {}) // the epoch moves at once; /me fails offline, so nobody is told yet
    onlineManager.setOnline(true)
    expect(await done).toMatchObject({ code: 'unauthenticated' })
    await settle()
    expect(posts()).toEqual([])
  })

  it('clear while one post is out and a second is queued: no second post', async () => {
    let release!: () => void
    server.use(
      http.post('*/api/data/conversations/:id/messages', async () => {
        await new Promise<void>((resolve) => (release = resolve))
        return data(message(CLIENT) as never)
      }),
    )
    const a = layer.chat.send({ conversationId: C1 }, { body: 'one', clientId: CLIENT }).catch(() => {})
    const b = layer.chat.send({ conversationId: C1 }, { body: 'two', clientId: CLIENT_2 }).catch(() => {})
    await settle()
    ;(layer.session as HttpSession).expire()
    release()
    await Promise.all([a, b])
    await settle()
    expect(posts()).toHaveLength(1)
  })

  it('a first direct send retargets the next ones to the same friend to the new conversation', async () => {
    const paths: string[] = []
    server.use(
      http.post('*/api/data/conversations/direct/messages', () => {
        paths.push('direct')
        return data({ conversationId: 'cNew', message: message(CLIENT, { conversationId: 'cNew' }) } as never)
      }),
      http.post('*/api/data/conversations/:id/messages', ({ params }) => {
        paths.push(String(params.id))
        return data(message(CLIENT_2, { conversationId: 'cNew' }) as never)
      }),
    )
    onlineManager.setOnline(false)
    const a = layer.chat.send({ userId: 'u2' }, { body: 'one', clientId: CLIENT })
    const b = layer.chat.send({ userId: 'u2' }, { body: 'two', clientId: CLIENT_2 })
    await settle()
    onlineManager.setOnline(true)
    await Promise.all([a, b])
    expect(paths).toEqual(['direct', 'cNew'])
  })

  it('keeps the draft written last when both threads have one', async () => {
    server.use(http.post('*/api/data/conversations/direct/messages', () => data({ conversationId: 'cNew', message: message(CLIENT, { conversationId: 'cNew' }) } as never)))
    await layer.drafts.saveChat('me', 'cNew', { body: 'newer there', savedAt: '2026-01-03T00:00:00.000Z' })
    await layer.drafts.saveChat('me', 'to:u2', { body: 'older here', savedAt: '2026-01-02T00:00:00.000Z' })
    await layer.chat.send({ userId: 'u2' }, { body: 'hi', clientId: CLIENT })
    expect((await layer.drafts.getChat('me', 'cNew'))?.body).toBe('newer there')
    await layer.drafts.saveChat('me', 'to:u2', { body: 'newest here', savedAt: '2026-01-04T00:00:00.000Z' })
    await layer.chat.send({ userId: 'u2' }, { body: 'hi again', clientId: CLIENT_2 })
    expect((await layer.drafts.getChat('me', 'cNew'))?.body).toBe('newest here')
  })
})

describe('typing', () => {
  it('goes through the live socket of this query client, at most one frame in 3 s for a conversation', async () => {
    const socket = openSocket()
    layer.chat.typing(C1)
    layer.chat.typing(C1)
    expect(socket.sent.filter((f) => (f as { t: string }).t === 'typing')).toEqual([{ t: 'typing', conversationId: C1 }])
  })

  it('does nothing, and does not fail, without a socket', () => {
    expect(() => layer.chat.typing(C1)).not.toThrow()
  })
})

describe('presence', () => {
  it('online gives the ids', async () => {
    server.use(http.get('*/api/data/presence', () => data({ online: ['u2', 'u3'] })))
    expect(await layer.presence.online()).toEqual(['u2', 'u3'])
  })

  it('getPrivacy reads and setPrivacy puts the choice, caches it and reads the online list and conversations again', async () => {
    server.use(
      http.get('*/api/data/prefs/privacy', () => data({ showOnline: true })),
      http.put('*/api/data/prefs/privacy', () => data({ showOnline: false })),
    )
    expect(await layer.presence.getPrivacy()).toEqual({ showOnline: true })
    queryClient.setQueryData(keys.presence, ['u2'])
    expect(await layer.presence.setPrivacy(false)).toEqual({ showOnline: false })
    expect(sent().at(-1)).toMatchObject({ method: 'PUT', path: '/api/data/prefs/privacy', body: { showOnline: false } })
    expect(queryClient.getQueryData(keys.privacy)).toEqual({ showOnline: false })
    expect(queryClient.getQueryState(keys.presence)?.isInvalidated).toBe(true)
  })

  it('setPrivacy shows the choice at once and puts the old one back when it fails', async () => {
    let release!: () => void
    server.use(
      http.put('*/api/data/prefs/privacy', async () => {
        await new Promise<void>((resolve) => (release = resolve))
        return failure(500, 'server')
      }),
    )
    queryClient.setQueryData(keys.privacy, { showOnline: true })
    const done = layer.presence.setPrivacy(false).catch((error: unknown) => error)
    await settle()
    expect(queryClient.getQueryData(keys.privacy)).toEqual({ showOnline: false })
    release()
    expect(await done).toBeInstanceOf(DataError)
    expect(queryClient.getQueryData(keys.privacy)).toEqual({ showOnline: true })
  })

  it('setPrivacy is refused offline with no request', async () => {
    onlineManager.setOnline(false)
    await expect(layer.presence.setPrivacy(true)).rejects.toMatchObject({ code: 'offline' })
    expect(sent()).toEqual([])
  })
})

describe('presence: two quick changes', () => {
  it('only the newest answer reaches the cache, whatever order the replies come in', async () => {
    const waiting: Array<(r: Response) => void> = []
    server.use(http.put('*/api/data/prefs/privacy', () => new Promise<Response>((resolve) => waiting.push(resolve))))
    queryClient.setQueryData(keys.privacy, { showOnline: true })
    const first = layer.presence.setPrivacy(false)
    await settle()
    const second = layer.presence.setPrivacy(true)
    await settle()
    expect(waiting).toHaveLength(2)
    waiting[1]!(data({ showOnline: true }))
    await second
    waiting[0]!(failure(500, 'server')) // the older one fails last: it must not put its old value back
    await first.catch(() => {})
    expect(queryClient.getQueryData(keys.privacy)).toEqual({ showOnline: true })
  })

  it('when two quick changes both fail, the cache ends with the server value, not the first one\'s optimistic value', async () => {
    const waiting: Array<(r: Response) => void> = []
    server.use(
      http.get('*/api/data/prefs/privacy', () => data({ showOnline: true })),
      http.put('*/api/data/prefs/privacy', () => new Promise<Response>((resolve) => waiting.push(resolve))),
    )
    // The switch is on screen, so the read is active and refetches when it is invalidated.
    const observer = new QueryObserver(queryClient, { queryKey: keys.privacy, queryFn: () => layer.presence.getPrivacy() })
    const unsubscribe = observer.subscribe(() => {})
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.privacy)).toEqual({ showOnline: true }))
    const first = layer.presence.setPrivacy(false).catch(() => {})
    await settle()
    const second = layer.presence.setPrivacy(true).catch(() => {})
    await settle()
    expect(waiting).toHaveLength(2)
    waiting[0]!(failure(500, 'server')) // the older one fails first ...
    await first
    waiting[1]!(failure(500, 'server')) // ... then the newest: its "before" was the older one's guess
    await second
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.privacy)).toEqual({ showOnline: true }))
    // It read the value again after the last answer (invalidation), instead of restoring a guess.
    await vi.waitFor(() => expect(sent().at(-1)).toMatchObject({ method: 'GET', path: '/api/data/prefs/privacy' }))
    unsubscribe()
  })

  it('when an older change succeeds and the newest fails, the online list and conversations are read again', async () => {
    const waiting: Array<(r: Response) => void> = []
    server.use(http.put('*/api/data/prefs/privacy', () => new Promise<Response>((resolve) => waiting.push(resolve))))
    queryClient.setQueryData(keys.privacy, { showOnline: true })
    queryClient.setQueryData(keys.presence, ['u2'])
    queryClient.setQueryData(keys.conversations, [])
    const first = layer.presence.setPrivacy(false).catch(() => {})
    await settle()
    const second = layer.presence.setPrivacy(true).catch(() => {})
    await settle()
    waiting[0]!(data({ showOnline: false })) // the server took the older change ...
    await first
    waiting[1]!(failure(500, 'server')) // ... and refused the newest
    await second
    expect(queryClient.getQueryState(keys.privacy)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(keys.presence)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(keys.conversations)?.isInvalidated).toBe(true)
  })

  it('a read that is out when the switch is pressed is cancelled, so it cannot overwrite the choice', async () => {
    let release!: () => void
    server.use(
      http.get('*/api/data/prefs/privacy', async () => {
        await new Promise<void>((resolve) => (release = resolve))
        return data({ showOnline: true })
      }),
      http.put('*/api/data/prefs/privacy', () => data({ showOnline: false })),
    )
    const read = queryClient.fetchQuery({ queryKey: keys.privacy, queryFn: () => layer.presence.getPrivacy() }).catch(() => {})
    await settle()
    await layer.presence.setPrivacy(false)
    release()
    await read
    await settle()
    expect(queryClient.getQueryData(keys.privacy)).toEqual({ showOnline: false })
  })
})
