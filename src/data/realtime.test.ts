import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MessageWire } from '@shared/chat-api.ts'
import type { Post } from '@shared/domain/types.ts'
import { REALTIME, WS_CLOSE, backoffDelay } from '@shared/rules/realtime.ts'
import { keys } from './http/keys'
import { ownLikes } from './http/own-likes'
import { createRealtime, mergeMessages, realtimeOf, socketUrl, type MessagesCache, type Realtime, type SocketLike } from './realtime'

class FakeSocket implements SocketLike {
  static all: FakeSocket[] = []
  onopen: SocketLike['onopen'] = null
  onmessage: SocketLike['onmessage'] = null
  onclose: SocketLike['onclose'] = null
  onerror: SocketLike['onerror'] = null
  sent: unknown[] = []
  closed: { code?: number; reason?: string } | undefined
  url: string
  constructor(url: string) {
    this.url = url
    FakeSocket.all.push(this)
  }
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  close(code?: number, reason?: string) {
    this.closed = { code, reason }
  }
  open() {
    this.onopen?.({})
  }
  frame(value: unknown) {
    this.onmessage?.({ data: typeof value === 'string' ? value : JSON.stringify(value) })
  }
  drop(code = 1006) {
    this.onclose?.({ code })
  }
}

const sockets = () => FakeSocket.all
const last = () => FakeSocket.all.at(-1)!

const msg = (id: string, extra: Partial<MessageWire> = {}): MessageWire => ({
  id,
  conversationId: 'c1',
  authorId: 'u2',
  clientId: `k-${id}`,
  body: `body ${id}`,
  images: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  ...extra,
})

const post = (id: string): Post =>
  ({ id, authorId: 'u2', type: 'text', caption: id, createdAt: '2026-01-02T00:00:00.000Z', likeCount: 1, commentCount: 1 }) as Post

let queryClient: QueryClient
let rt: Realtime
let fetchMock: ReturnType<typeof vi.fn>
let sessionEnded: ReturnType<typeof vi.fn>
let random: number
let threadReads: ReturnType<typeof vi.fn>

function make(extra: Partial<Parameters<typeof createRealtime>[0]> = {}) {
  rt = createRealtime({
    queryClient,
    url: 'ws://localhost/api/ws',
    me: 'me',
    socket: (url) => new FakeSocket(url),
    random: () => random,
    fetch: fetchMock as unknown as typeof fetch,
    onSessionEnded: sessionEnded as unknown as () => void,
    ...extra,
  })
  return rt
}

/** Starts, opens the first socket and returns it. */
function up() {
  make()
  rt.start()
  const s = last()
  s.open()
  return s
}

const invalidated = () => vi.spyOn(queryClient, 'invalidateQueries')
const keysOf = (spy: ReturnType<typeof invalidated>) => spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey))
const sawKey = (spy: ReturnType<typeof invalidated>, key: readonly unknown[]) => keysOf(spy).includes(JSON.stringify(key))

const setVisibility = (value: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
  document.dispatchEvent(new Event('visibilitychange'))
}

const page = (items: MessageWire[], hasMore = false) =>
  Promise.resolve(new Response(JSON.stringify({ data: { items, hasMore } }), { status: 200, headers: { 'Content-Type': 'application/json' } }))

beforeEach(() => {
  vi.useFakeTimers()
  FakeSocket.all = []
  queryClient = new QueryClient()
  fetchMock = vi.fn()
  sessionEnded = vi.fn()
  random = 0.5
})
afterEach(() => {
  rt?.stop()
  vi.useRealTimers()
  queryClient.clear()
  Reflect.deleteProperty(document, 'visibilityState')
  vi.restoreAllMocks()
})

describe('connection states', () => {
  it('is closed before start, connecting after it, open on open', () => {
    make()
    expect(rt.state()).toBe('closed')
    rt.start()
    expect(rt.state()).toBe('connecting')
    expect(last().url).toBe('ws://localhost/api/ws')
    last().open()
    expect(rt.state()).toBe('open')
  })

  it('tells subscribers of each change, once', () => {
    make()
    const fn = vi.fn()
    const off = rt.subscribe(fn)
    rt.start()
    last().open()
    last().drop()
    expect(fn).toHaveBeenCalledTimes(3)
    off()
    rt.stop()
    expect(fn).toHaveBeenCalledTimes(3)
  })

  it('reconnects after a drop, and stop() closes for good', () => {
    const s = up()
    s.drop()
    expect(rt.state()).toBe('reconnecting')
    rt.stop()
    expect(rt.state()).toBe('closed')
    vi.advanceTimersByTime(60_000)
    expect(sockets()).toHaveLength(1)
  })

  it('stop() closes the open socket with a normal close and ignores what it still says', () => {
    const s = up()
    rt.stop()
    expect(s.closed?.code).toBe(1000)
    expect(s.onmessage).toBeNull()
    expect(rt.state()).toBe('closed')
  })

  it('can start again after stop()', () => {
    up()
    rt.stop()
    rt.start()
    expect(rt.state()).toBe('connecting')
    expect(sockets()).toHaveLength(2)
  })

  it('start() twice opens one socket', () => {
    make()
    rt.start()
    rt.start()
    expect(sockets()).toHaveLength(1)
  })

  it('socketUrl follows the page protocol', () => {
    expect(socketUrl({ protocol: 'https:', host: 'app.example' })).toBe('wss://app.example/api/ws')
    expect(socketUrl({ protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/api/ws')
  })
})

describe('backoff', () => {
  it.each([
    [0, 0],
    [0.5, 0.5],
    [1, 1],
  ])('waits backoffDelay(attempt, %s) before each retry, doubling up to 30 s', (r) => {
    random = r
    make()
    rt.start()
    for (let attempt = 0; attempt < 8; attempt++) {
      const wait = backoffDelay(attempt, r)
      const before = sockets().length
      last().drop()
      vi.advanceTimersByTime(wait - 1)
      expect(sockets()).toHaveLength(before)
      vi.advanceTimersByTime(1)
      expect(sockets()).toHaveLength(before + 1)
      expect(wait).toBeLessThanOrEqual(30_000)
    }
  })

  it('first retry is within 0.8 to 1.2 s, and a late one never above 30 s', () => {
    for (const r of [0, 1]) {
      expect(backoffDelay(0, r)).toBeGreaterThanOrEqual(800)
      expect(backoffDelay(0, r)).toBeLessThanOrEqual(1200)
      expect(backoffDelay(20, r)).toBeLessThanOrEqual(30_000)
    }
  })

  it('starts over after a successful open', () => {
    make()
    rt.start()
    for (let i = 0; i < 4; i++) {
      last().drop()
      vi.advanceTimersByTime(backoffDelay(i, 0.5))
    }
    last().open()
    const count = sockets().length
    last().drop()
    vi.advanceTimersByTime(backoffDelay(0, 0.5) - 1)
    expect(sockets()).toHaveLength(count)
    vi.advanceTimersByTime(1)
    expect(sockets()).toHaveLength(count + 1)
  })
})

describe('visible and online', () => {
  it('reconnects at once when the tab becomes visible', () => {
    make()
    rt.start()
    last().open()
    setVisibility('hidden')
    last().drop()
    vi.advanceTimersByTime(60_000)
    // A hidden tab does not reconnect.
    expect(sockets()).toHaveLength(1)
    expect(rt.state()).toBe('reconnecting')
    setVisibility('visible')
    expect(sockets()).toHaveLength(2)
  })

  it('reconnects at once when visible while the retry timer is still waiting', () => {
    const s = up()
    s.drop()
    expect(sockets()).toHaveLength(1)
    setVisibility('visible')
    expect(sockets()).toHaveLength(2)
    // The old timer does not open a third.
    vi.advanceTimersByTime(5_000)
    expect(sockets()).toHaveLength(2)
  })

  it('does not reconnect while offline, and does at once on the online event', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const s = up()
    s.drop()
    vi.advanceTimersByTime(5_000)
    expect(sockets()).toHaveLength(1)
    online.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    expect(sockets()).toHaveLength(2)
  })

  it('keeps the open socket when the tab is hidden', () => {
    const s = up()
    setVisibility('hidden')
    // Ten minutes hidden, the server answering each ping.
    for (let t = 0; t < 10 * 60_000; t += REALTIME.pingMs) {
      vi.advanceTimersByTime(REALTIME.pingMs)
      s.frame({ t: 'pong' })
    }
    expect(s.closed).toBeUndefined()
    expect(rt.state()).toBe('open')
    expect(sockets()).toHaveLength(1)
  })
})

describe('liveness', () => {
  it('sends a JSON ping every 25 s and stays open when the pong comes', () => {
    const s = up()
    vi.advanceTimersByTime(REALTIME.pingMs)
    expect(s.sent).toEqual([{ t: 'ping' }])
    vi.advanceTimersByTime(REALTIME.pongWaitMs - 1)
    s.frame({ t: 'pong' })
    vi.advanceTimersByTime(REALTIME.pingMs)
    expect(rt.state()).toBe('open')
    expect(s.closed).toBeUndefined()
  })

  it('reconnects when no pong comes 10 s after a ping', () => {
    const s = up()
    vi.advanceTimersByTime(REALTIME.pingMs + REALTIME.pongWaitMs - 1)
    expect(rt.state()).toBe('open')
    vi.advanceTimersByTime(1)
    expect(rt.state()).toBe('reconnecting')
    expect(s.closed?.code).toBe(4000)
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    expect(sockets()).toHaveLength(2)
  })

  it('stops pinging a socket that closed', () => {
    const s = up()
    s.drop()
    vi.advanceTimersByTime(REALTIME.pingMs * 3)
    expect(s.sent).toEqual([])
  })
})

describe('close codes', () => {
  it.each([WS_CLOSE.sessionEnded, WS_CLOSE.blocked])('%i stops for good and reads the session again', (code) => {
    const spy = invalidated()
    const s = up()
    s.drop(code)
    expect(rt.state()).toBe('closed')
    vi.advanceTimersByTime(10 * 60_000)
    expect(sockets()).toHaveLength(1)
    expect(sawKey(spy, keys.session)).toBe(true)
    expect(sessionEnded).toHaveBeenCalledTimes(1)
    // And a visible tab does not bring it back.
    setVisibility('visible')
    expect(sockets()).toHaveLength(1)
  })

  it.each([WS_CLOSE.tooMany, WS_CLOSE.goingAway, WS_CLOSE.failed, 1006])('%i reconnects with backoff', (code) => {
    const s = up()
    s.drop(code)
    expect(rt.state()).toBe('reconnecting')
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    expect(sockets()).toHaveLength(2)
    expect(sessionEnded).not.toHaveBeenCalled()
  })
})

describe('after the session ended', () => {
  it('starts again when the session read finds the same person, and that open catches up', async () => {
    const read = vi.fn(() => true)
    make({ onSessionRead: read })
    rt.start()
    last().open()
    last().drop(WS_CLOSE.sessionEnded)
    expect(rt.state()).toBe('closed')
    await vi.waitFor(() => expect(sockets()).toHaveLength(2))
    expect(read).toHaveBeenCalledTimes(1)
    expect(rt.state()).toBe('connecting')
    const spy = invalidated()
    last().open()
    // It was open before, so this open catches up: the polled keys and the open thread are read again.
    expect(sawKey(spy, keys.conversations)).toBe(true)
    expect(sawKey(spy, keys.messagesAll)).toBe(true)
  })

  it('stays closed when the session read finds nobody', async () => {
    make({ onSessionRead: () => false })
    rt.start()
    last().open()
    last().drop(WS_CLOSE.blocked)
    await vi.advanceTimersByTimeAsync(0)
    await Promise.resolve()
    expect(sockets()).toHaveLength(1)
    expect(rt.state()).toBe('closed')
  })

  it('stays closed when stop() came before the session read ended', async () => {
    make({ onSessionRead: () => true })
    rt.start()
    last().open()
    last().drop(WS_CLOSE.sessionEnded)
    rt.stop()
    await vi.advanceTimersByTimeAsync(0)
    expect(sockets()).toHaveLength(1)
  })
})

describe('connect timeout', () => {
  it('drops a connection that has not opened after 10 s and tries again', () => {
    make()
    rt.start()
    const first = last()
    vi.advanceTimersByTime(9_999)
    expect(first.closed).toBeUndefined()
    vi.advanceTimersByTime(1)
    expect(first.closed?.code).toBe(4000)
    expect(rt.state()).toBe('reconnecting')
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    expect(sockets()).toHaveLength(2)
  })

  it('does not fire once the socket opened', () => {
    const s = up()
    vi.advanceTimersByTime(REALTIME.pingMs - 1)
    expect(s.closed).toBeUndefined()
    expect(rt.state()).toBe('open')
  })
})

describe('the data layer path to the socket', () => {
  it('realtimeOf gives the started socket of a query client, and nothing after stop()', () => {
    make()
    expect(realtimeOf(queryClient)).toBeUndefined()
    rt.start()
    expect(realtimeOf(queryClient)).toBe(rt)
    rt.stop()
    expect(realtimeOf(queryClient)).toBeUndefined()
  })
})

describe('open', () => {
  it('invalidates presence on every open, the first included', () => {
    const spy = invalidated()
    const s = up()
    expect(keysOf(spy).filter((k) => k === JSON.stringify(keys.presence))).toHaveLength(1)
    s.drop()
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    last().open()
    expect(keysOf(spy).filter((k) => k === JSON.stringify(keys.presence))).toHaveLength(2)
  })

  it('calls onOpen listeners on every open', () => {
    make()
    const fn = vi.fn()
    const off = rt.onOpen(fn)
    rt.start()
    last().open()
    last().drop()
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    last().open()
    expect(fn).toHaveBeenCalledTimes(2)
    off()
    last().drop()
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    last().open()
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('on the first open reads what polling would, but no thread page', () => {
    const spy = invalidated()
    up()
    for (const key of [keys.conversationList, keys.notifications, keys.incoming, keys.feedHeads, keys.chatUnread]) {
      expect(sawKey(spy, key)).toBe(true)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

/** A cached thread with an observer, as an open thread has. */
function openThread(id: string, items: MessageWire[]) {
  queryClient.setQueryData<MessagesCache>(keys.messages(id), { items, hasMore: true })
  // The thread's own read (what RC.12 does): here it hands back what is cached, and counts.
  const reads = vi.fn(() => queryClient.getQueryData<MessagesCache>(keys.messages(id))!)
  threadReads = reads
  const observer = new QueryObserver(queryClient, { queryKey: keys.messages(id), queryFn: reads, staleTime: Infinity })
  return observer.subscribe(() => {})
}

describe('catch-up on reopen', () => {
  function reopen() {
    const s = up()
    s.drop()
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    last().open()
  }

  it('reads after the newest id of the open thread until hasMore is false, and merges', async () => {
    const off = openThread('c1', [msg('m1'), msg('m2')])
    fetchMock
      .mockImplementationOnce(() => page([msg('m3'), msg('m4')], true))
      .mockImplementationOnce(() => page([msg('m5')], false))
    reopen()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const urls = fetchMock.mock.calls.map((c) => String(c[0]))
    expect(urls[0]).toMatch(/\/api\/data\/conversations\/c1\/messages\?after=m2$/)
    expect(urls[1]).toMatch(/\/api\/data\/conversations\/c1\/messages\?after=m4$/)
    await vi.waitFor(() =>
      expect(queryClient.getQueryData<MessagesCache>(keys.messages('c1'))?.items.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']),
    )
    off()
  })

  it('catches up only the open thread; others are marked old without a request', async () => {
    const off = openThread('c1', [msg('m1')])
    queryClient.setQueryData<MessagesCache>(keys.messages('c2'), { items: [msg('x1', { conversationId: 'c2' })], hasMore: false })
    fetchMock.mockImplementation(() => page([], false))
    reopen()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/conversations/c1/messages')
    expect(queryClient.getQueryState(keys.messages('c2'))?.isInvalidated).toBe(true)
    off()
  })

  it('invalidates the list, notifications, feed heads and the unread count', () => {
    const spy = invalidated()
    reopen()
    for (const key of [keys.conversations, keys.notifications, keys.feedHeads, keys.chatUnread]) {
      expect(sawKey(spy, key)).toBe(true)
    }
  })

  it('reads an open thread again when the catch-up fails', async () => {
    const off = openThread('c1', [msg('m1')])
    fetchMock.mockImplementation(() => Promise.resolve(new Response('nope', { status: 500 })))
    const spy = invalidated()
    reopen()
    await vi.waitFor(() => expect(spy.mock.calls.some((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey) === JSON.stringify(keys.messages('c1')) && !('refetchType' in (c[0] as object)))).toBe(true))
    off()
  })

  it('does not apply a catch-up that a later reopen replaced', async () => {
    const off = openThread('c1', [msg('m1')])
    let release!: (r: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)))
    reopen()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    fetchMock.mockImplementation(() => page([msg('m9')], false))
    last().drop()
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    last().open()
    release(await page([msg('m2')], false))
    await vi.waitFor(() =>
      expect(queryClient.getQueryData<MessagesCache>(keys.messages('c1'))?.items.map((m) => m.id)).toEqual(['m1', 'm9']),
    )
    off()
  })

  it('keeps its cursor when a live message lands between two pages', async () => {
    const off = openThread('c1', [msg('m1')])
    let release!: (r: Response) => void
    fetchMock
      .mockImplementationOnce(() => new Promise<Response>((r) => (release = r)))
      .mockImplementationOnce(() => page([msg('m5')], false))
    reopen()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    // The live message arrives while page 1 is out: the cache now ends at m9.
    last().frame({ t: 'message.new', message: msg('m9') })
    release(await page([msg('m2'), msg('m3'), msg('m4')], true))
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(String(fetchMock.mock.calls[1]![0])).toMatch(/after=m4$/)
    await vi.waitFor(() =>
      expect(queryClient.getQueryData<MessagesCache>(keys.messages('c1'))?.items.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm9']),
    )
    off()
  })

  it('stops at 50 pages and reads the newest page again', async () => {
    const off = openThread('c1', [msg('m000')])
    let n = 0
    fetchMock.mockImplementation(() => page([msg(`m${String(++n).padStart(3, '0')}`)], true))
    reopen()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(50))
    await vi.waitFor(() => expect(threadReads).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledTimes(50)
    off()
  })

  it('reads the newest page of an open thread again after the pages, so edits and deletes show', async () => {
    const off = openThread('c1', [msg('m1', { body: 'old' })])
    fetchMock.mockImplementation(() => page([msg('m2')], false))
    reopen()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(threadReads).toHaveBeenCalled())
    off()
  })
})

describe('message events', () => {
  it('an edit never adds a message that is not cached', () => {
    const s = up()
    queryClient.setQueryData<MessagesCache>(keys.messages('c1'), { items: [msg('m1')], hasMore: false })
    s.frame({ t: 'message.edited', message: msg('m7') })
    expect(queryClient.getQueryData<MessagesCache>(keys.messages('c1'))?.items.map((m) => m.id)).toEqual(['m1'])
  })

  it('a new message older than the oldest cached one is not added while older pages remain, but is when the cache is whole', () => {
    const s = up()
    queryClient.setQueryData<MessagesCache>(keys.messages('c1'), { items: [msg('m5')], hasMore: true })
    s.frame({ t: 'message.new', message: msg('m2') })
    expect(queryClient.getQueryData<MessagesCache>(keys.messages('c1'))?.items.map((m) => m.id)).toEqual(['m5'])
    s.frame({ t: 'message.new', message: msg('m6') })
    expect(queryClient.getQueryData<MessagesCache>(keys.messages('c1'))?.items.map((m) => m.id)).toEqual(['m5', 'm6'])
    queryClient.setQueryData<MessagesCache>(keys.messages('c1'), { items: [msg('m5')], hasMore: false })
    s.frame({ t: 'message.new', message: msg('m2') })
    expect(queryClient.getQueryData<MessagesCache>(keys.messages('c1'))?.items.map((m) => m.id)).toEqual(['m2', 'm5'])
  })

  it('does not read the single conversation again on a message event', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'message.new', message: msg('m2') })
    expect(sawKey(spy, keys.conversation('c1'))).toBe(false)
  })

  it('puts a new message in a cached thread once, even when it arrives twice', () => {
    const s = up()
    queryClient.setQueryData<MessagesCache>(keys.messages('c1'), { items: [msg('m1')], hasMore: false })
    s.frame({ t: 'message.new', message: msg('m2') })
    s.frame({ t: 'message.new', message: msg('m2') })
    expect(queryClient.getQueryData<MessagesCache>(keys.messages('c1'))?.items.map((m) => m.id)).toEqual(['m1', 'm2'])
  })

  it('dedupes by clientId: the echo of our own send replaces, not adds', () => {
    const s = up()
    queryClient.setQueryData<MessagesCache>(keys.messages('c1'), { items: [msg('m1')], hasMore: false })
    s.frame({ t: 'message.new', message: msg('m2', { clientId: 'same' }) })
    s.frame({ t: 'message.new', message: msg('m2b', { clientId: 'same' }) })
    expect(queryClient.getQueryData<MessagesCache>(keys.messages('c1'))?.items.map((m) => m.id)).toEqual(['m1', 'm2b'])
  })

  it('does not make a cache for a thread nobody loaded', () => {
    const s = up()
    s.frame({ t: 'message.new', message: msg('m2') })
    expect(queryClient.getQueryData(keys.messages('c1'))).toBeUndefined()
  })

  it('then invalidates the conversation list and the unread count', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'message.new', message: msg('m2') })
    expect(sawKey(spy, keys.conversationList)).toBe(true)
    expect(sawKey(spy, keys.chatUnread)).toBe(true)
  })

  it('replaces an edited message in place', () => {
    const s = up()
    queryClient.setQueryData<MessagesCache>(keys.messages('c1'), { items: [msg('m1'), msg('m2')], hasMore: false })
    s.frame({ t: 'message.edited', message: msg('m1', { body: 'fixed', editedAt: '2026-12-01T10:05:00.000Z' }) })
    const items = queryClient.getQueryData<MessagesCache>(keys.messages('c1'))!.items
    expect(items.map((m) => [m.id, m.body])).toEqual([
      ['m1', 'fixed'],
      ['m2', 'body m2'],
    ])
  })

  it('turns a deleted message into a tombstone with no content', () => {
    const s = up()
    queryClient.setQueryData<MessagesCache>(keys.messages('c1'), {
      items: [msg('m1', { code: { text: 'x' } }), msg('m2')],
      hasMore: false,
    })
    s.frame({ t: 'message.deleted', conversationId: 'c1', id: 'm1' })
    const [first, second] = queryClient.getQueryData<MessagesCache>(keys.messages('c1'))!.items
    expect(first).toMatchObject({ id: 'm1', images: [] })
    expect(first!.deletedAt).toBeTruthy()
    expect(first!.body).toBeUndefined()
    expect(first!.code).toBeUndefined()
    expect(second!.body).toBe('body m2')
  })

  it('keeps the order of a message that arrives out of order', () => {
    expect(mergeMessages([msg('m1'), msg('m3')], [msg('m2')]).map((m) => m.id)).toEqual(['m1', 'm2', 'm3'])
  })

  it('conversation.changed reads the conversation and its messages again', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'conversation.changed', conversationId: 'c1' })
    expect(sawKey(spy, keys.conversations)).toBe(true)
    expect(sawKey(spy, keys.messages('c1'))).toBe(true)
  })

  it('read invalidates that conversation; our own read also the list and the unread count', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'read', conversationId: 'c1', userId: 'u2', messageId: 'm1' })
    expect(sawKey(spy, keys.conversation('c1'))).toBe(true)
    expect(sawKey(spy, keys.chatUnread)).toBe(false)
    s.frame({ t: 'read', conversationId: 'c1', userId: 'me', messageId: 'm1' })
    expect(sawKey(spy, keys.chatUnread)).toBe(true)
  })
})

describe('typing', () => {
  it('shows the typist for 6 s, and a new signal starts the 6 s again', () => {
    const s = up()
    s.frame({ t: 'typing', conversationId: 'c1', userId: 'u2' })
    expect(queryClient.getQueryData(keys.typing('c1'))).toEqual(['u2'])
    vi.advanceTimersByTime(REALTIME.typingExpireMs - 1)
    s.frame({ t: 'typing', conversationId: 'c1', userId: 'u2' })
    vi.advanceTimersByTime(REALTIME.typingExpireMs - 1)
    expect(queryClient.getQueryData(keys.typing('c1'))).toEqual(['u2'])
    vi.advanceTimersByTime(1)
    expect(queryClient.getQueryData(keys.typing('c1'))).toEqual([])
  })

  it('tracks two people and clears the typist when their message arrives', () => {
    const s = up()
    s.frame({ t: 'typing', conversationId: 'c1', userId: 'u2' })
    s.frame({ t: 'typing', conversationId: 'c1', userId: 'u3' })
    expect(queryClient.getQueryData(keys.typing('c1'))).toEqual(['u2', 'u3'])
    s.frame({ t: 'message.new', message: msg('m1', { authorId: 'u2' }) })
    expect(queryClient.getQueryData(keys.typing('c1'))).toEqual(['u3'])
  })

  it('ignores our own typing', () => {
    const s = up()
    s.frame({ t: 'typing', conversationId: 'c1', userId: 'me' })
    expect(queryClient.getQueryData(keys.typing('c1'))).toBeUndefined()
  })

  it('sends at most one typing frame every 3 s per conversation', () => {
    const s = up()
    rt.sendTyping('c1')
    rt.sendTyping('c1')
    rt.sendTyping('c2')
    expect(s.sent).toEqual([
      { t: 'typing', conversationId: 'c1' },
      { t: 'typing', conversationId: 'c2' },
    ])
    vi.advanceTimersByTime(REALTIME.typingSendMs - 1)
    rt.sendTyping('c1')
    expect(s.sent).toHaveLength(2)
    vi.advanceTimersByTime(1)
    rt.sendTyping('c1')
    expect(s.sent).toHaveLength(3)
  })

  it('sends nothing while the socket is not open', () => {
    make()
    rt.start()
    rt.sendTyping('c1')
    expect(last().sent).toEqual([])
  })
})

describe('presence', () => {
  it('adds and removes a friend in the cached list', () => {
    const s = up()
    queryClient.setQueryData<string[]>(keys.presence, ['u2'])
    s.frame({ t: 'presence', userId: 'u3', online: true })
    s.frame({ t: 'presence', userId: 'u3', online: true })
    expect(queryClient.getQueryData(keys.presence)).toEqual(['u2', 'u3'])
    s.frame({ t: 'presence', userId: 'u2', online: false })
    expect(queryClient.getQueryData(keys.presence)).toEqual(['u3'])
  })

  it('makes no partial list when none is cached', () => {
    const s = up()
    s.frame({ t: 'presence', userId: 'u3', online: true })
    expect(queryClient.getQueryData(keys.presence)).toBeUndefined()
  })
})

describe('live counts and hints', () => {
  it('post.counts patches every copy of the post', () => {
    const s = up()
    queryClient.setQueryData(keys.post('p1'), post('p1'))
    s.frame({ t: 'post.counts', postId: 'p1', likeCount: 5, commentCount: 3, actorId: 'u2' })
    expect(queryClient.getQueryData<Post>(keys.post('p1'))).toMatchObject({ likeCount: 5, commentCount: 3 })
  })

  it('our own post.counts is ignored while this tab has a change of the post in hand, and for 5 s after it', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = up()
      queryClient.setQueryData(keys.post('p1'), { ...post('p1'), likeCount: 5 })
      ownLikes.begin(queryClient, 'p1')
      s.frame({ t: 'post.counts', postId: 'p1', likeCount: 9, commentCount: 0, reactions: ['wow'], actorId: 'me' })
      expect(queryClient.getQueryData<Post>(keys.post('p1'))).toMatchObject({ likeCount: 5 })
      ownLikes.end(queryClient, 'p1')
      vi.setSystemTime(Date.now() + 4_000)
      s.frame({ t: 'post.counts', postId: 'p1', likeCount: 9, commentCount: 0, actorId: 'me' })
      expect(queryClient.getQueryData<Post>(keys.post('p1'))).toMatchObject({ likeCount: 5 })
      vi.setSystemTime(Date.now() + 2_000)
      s.frame({ t: 'post.counts', postId: 'p1', likeCount: 9, commentCount: 0, reactions: ['wow'], actorId: 'me' })
      expect(queryClient.getQueryData<Post>(keys.post('p1'))).toMatchObject({ likeCount: 9, topReactions: ['wow'] })
    } finally {
      vi.useRealTimers()
    }
  })

  it('our own post.counts with no change of this tab (another tab or device of the person) is applied', () => {
    const s = up()
    queryClient.setQueryData(keys.post('p1'), post('p1'))
    s.frame({ t: 'post.counts', postId: 'p1', likeCount: 2, commentCount: 0, reactions: ['fire'], actorId: 'me' })
    expect(queryClient.getQueryData<Post>(keys.post('p1'))).toMatchObject({ likeCount: 2, topReactions: ['fire'] })
  })

  it('post.counts also sets the top reactions and takes them away when absent', () => {
    const s = up()
    queryClient.setQueryData(keys.post('p1'), post('p1'))
    s.frame({ t: 'post.counts', postId: 'p1', likeCount: 5, commentCount: 3, reactions: ['like', 'fire'], actorId: 'u2' })
    expect(queryClient.getQueryData<Post>(keys.post('p1'))).toMatchObject({ likeCount: 5, topReactions: ['like', 'fire'] })
    s.frame({ t: 'post.counts', postId: 'p1', likeCount: 4, commentCount: 3, actorId: 'u2' })
    const after = queryClient.getQueryData<Post>(keys.post('p1'))
    expect(after).toMatchObject({ likeCount: 4 })
    expect(after).not.toHaveProperty('topReactions')
  })

  it('post.counts patches the top reactions in the feed copies too', () => {
    const s = up()
    queryClient.setQueryData(keys.feed('everyone', 'all'), { pages: [{ items: [post('p1')], hasMore: false, nextCursor: null }], pageParams: [undefined] })
    s.frame({ t: 'post.counts', postId: 'p1', likeCount: 2, commentCount: 0, reactions: ['laugh'], actorId: 'u2' })
    const feed = queryClient.getQueryData<{ pages: { items: Post[] }[] }>(keys.feed('everyone', 'all'))
    expect(feed?.pages[0]?.items[0]).toMatchObject({ likeCount: 2, topReactions: ['laugh'] })
  })

  it('post.counts for a post nobody holds does nothing', () => {
    const s = up()
    s.frame({ t: 'post.counts', postId: 'p9', likeCount: 5, commentCount: 3, actorId: 'u2' })
    expect(queryClient.getQueryData(keys.post('p9'))).toBeUndefined()
  })

  it('feed.posted invalidates the feed heads unless it is ours', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'feed.posted', authorId: 'me' })
    expect(sawKey(spy, keys.feedHeads)).toBe(false)
    s.frame({ t: 'feed.posted', authorId: 'u2' })
    expect(sawKey(spy, keys.feedHeads)).toBe(true)
  })

  it('alert.changed sets the count and also reads it and the lists again', () => {
    const s = up()
    queryClient.setQueryData(keys.unread, 1)
    const spy = invalidated()
    s.frame({ t: 'alert.changed', unread: 4 })
    expect(queryClient.getQueryData(keys.unread)).toBe(4)
    expect(sawKey(spy, keys.notifications)).toBe(true)
    expect(sawKey(spy, keys.incoming)).toBe(true)
  })

  it('comment.changed invalidates that post comments unless it is ours', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'comment.changed', postId: 'p1', actorId: 'me' })
    expect(sawKey(spy, keys.commentsOf('p1'))).toBe(false)
    s.frame({ t: 'comment.changed', postId: 'p1', actorId: 'u2' })
    expect(sawKey(spy, keys.commentsOf('p1'))).toBe(true)
  })
})

describe('listing.changed (MK.8)', () => {
  const optionsOf = (spy: ReturnType<typeof invalidated>, key: readonly unknown[]) =>
    spy.mock.calls.map((c) => c[0] as { queryKey: unknown; refetchType?: string }).filter((o) => JSON.stringify(o.queryKey) === JSON.stringify(key))

  it('reads the listing, its reviews, the post and Popular again (the event names nobody and is never sent to the actor)', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'listing.changed', postId: 'p1' })
    expect(sawKey(spy, keys.listing('p1'))).toBe(true)
    expect(sawKey(spy, keys.listingRatings('p1'))).toBe(true)
    expect(sawKey(spy, keys.post('p1'))).toBe(true)
    expect(sawKey(spy, keys.marketPopular)).toBe(true)
  })

  it('marks the market lists, the feeds and the profile lists old without reading the open ones again', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'listing.changed', postId: 'p1' })
    for (const key of [keys.marketLists, keys.feeds, keys.userPostsAll]) {
      expect(optionsOf(spy, key)).toEqual([{ queryKey: key, refetchType: 'none' }])
    }
  })

  it('does not touch another listing or post', () => {
    const s = up()
    queryClient.setQueryData(keys.listing('p2'), { postId: 'p2' })
    queryClient.setQueryData(keys.post('p2'), post('p2'))
    s.frame({ t: 'listing.changed', postId: 'p1' })
    expect(queryClient.getQueryState(keys.listing('p2'))?.isInvalidated).toBe(false)
    expect(queryClient.getQueryState(keys.post('p2'))?.isInvalidated).toBe(false)
  })

  it('a known event that does not parse is ignored (it names no conversation)', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'listing.changed' })
    expect(sawKey(spy, keys.marketPopular)).toBe(false)
  })

  it('after a reopen the listings, Popular and the market lists are read again', () => {
    const s = up()
    s.drop()
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    const spy = invalidated()
    last().open()
    expect(sawKey(spy, keys.listings)).toBe(true)
    expect(sawKey(spy, keys.listingRatingsAll)).toBe(true)
    expect(sawKey(spy, keys.marketPopular)).toBe(true)
    expect(sawKey(spy, keys.marketLists)).toBe(true)
  })
})

describe('frames that do not parse', () => {
  it('a known kind with a value this client does not know reads that thread again', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'message.new', message: { ...msg('m2'), system: { kind: 'teleported', actorId: 'u2' } } })
    expect(sawKey(spy, keys.messages('c1'))).toBe(true)
  })

  it('a known kind with the conversation id missing changes nothing', () => {
    const s = up()
    const spy = invalidated()
    const before = spy.mock.calls.length
    s.frame({ t: 'message.deleted', id: 'm1' })
    expect(spy.mock.calls.length).toBe(before)
  })

  it('ignores an unknown kind, bad JSON, a frame that is not an object and binary data', () => {
    const s = up()
    const spy = invalidated()
    s.frame({ t: 'message.exploded', conversationId: 'c1' })
    s.frame('{not json')
    s.frame('42')
    s.frame('null')
    s.onmessage?.({ data: new ArrayBuffer(4) })
    expect(spy).not.toHaveBeenCalled()
    expect(rt.state()).toBe('open')
  })
})

describe('an event during the first fetch of a query', () => {
  it('is not lost: the query reads again once the first fetch settles (§8.5)', async () => {
    const s = up()
    let n = 0
    const releases: Array<() => void> = []
    // The server's answer is read when the request is made: the first fetch gets the old count, the second the new one.
    const queryFn = () => {
      const value = n++ === 0 ? 0 : 3
      return new Promise<number>((resolve) => releases.push(() => resolve(value)))
    }
    const observer = new QueryObserver(queryClient, { queryKey: keys.chatUnread, queryFn, staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => {})
    expect(queryClient.getQueryState(keys.chatUnread)?.fetchStatus).toBe('fetching')
    expect(queryClient.getQueryData(keys.chatUnread)).toBeUndefined()

    s.frame({ t: 'message.new', message: msg('m2') })
    releases[0]!() // the first fetch settles with the old value
    await vi.waitFor(() => expect(releases.length).toBe(2))
    releases[1]!()
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.chatUnread)).toBe(3))
    expect(n).toBe(2)
    unsubscribe()
  })

  it('reads once more at most, however many events arrive meanwhile', async () => {
    const s = up()
    let n = 0
    const releases: Array<() => void> = []
    const queryFn = () => {
      n++
      return new Promise<number>((resolve) => releases.push(() => resolve(n)))
    }
    const unsubscribe = new QueryObserver(queryClient, { queryKey: keys.chatUnread, queryFn, staleTime: Infinity }).subscribe(() => {})
    s.frame({ t: 'message.new', message: msg('m2') })
    s.frame({ t: 'message.new', message: msg('m3') })
    releases[0]!()
    await vi.waitFor(() => expect(releases.length).toBe(2))
    releases[1]!()
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.chatUnread)).toBe(2))
    await vi.advanceTimersByTimeAsync(0)
    expect(n).toBe(2)
    unsubscribe()
  })

  it('reads again after a first fetch that fails', async () => {
    const s = up()
    let n = 0
    const queryFn = () => {
      n++
      return n === 1 ? new Promise<number>((_, reject) => setTimeout(() => reject(new Error('down')), 10)) : Promise.resolve(3)
    }
    const unsubscribe = new QueryObserver(queryClient, { queryKey: keys.chatUnread, queryFn, retry: false, staleTime: Infinity }).subscribe(() => {})
    s.frame({ t: 'message.new', message: msg('m2') })
    await vi.advanceTimersByTimeAsync(20)
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.chatUnread)).toBe(3))
    expect(n).toBe(2)
    unsubscribe()
  })

  it('waits for the query\'s own fetch when nobody watches the query now, then leaves it stale for the next reader', async () => {
    const s = up()
    let n = 0
    const releases: Array<() => void> = []
    const queryFn = () => {
      n++
      return new Promise<number>((resolve) => releases.push(() => resolve(n)))
    }
    new QueryObserver(queryClient, { queryKey: keys.chatUnread, queryFn, staleTime: Infinity }).subscribe(() => {})()
    expect(queryClient.getQueryState(keys.chatUnread)?.fetchStatus).toBe('fetching')
    const spy = invalidated()
    s.frame({ t: 'message.new', message: msg('m2') })
    await vi.advanceTimersByTimeAsync(0)
    // No second invalidation of this query yet: the first fetch is still in flight (an early one would join it again).
    expect(spy.mock.calls.filter((c) => (c[0] as { exact?: boolean }).exact).length).toBe(0)
    releases[0]!()
    await vi.waitFor(() => expect(spy.mock.calls.filter((c) => (c[0] as { exact?: boolean }).exact).length).toBe(1))
    expect(queryClient.getQueryState(keys.chatUnread)?.isInvalidated).toBe(true)
    expect(n).toBe(1) // nobody watches: it waits for the next reader
  })

  it('schedules no extra read when the invalidation only marks stale (a catch-up of threads nobody has open)', async () => {
    const s = up()
    let release!: () => void
    new QueryObserver(queryClient, { queryKey: keys.messages('c2'), queryFn: () => new Promise<MessagesCache>((r) => (release = () => r({ items: [], hasMore: false }))), staleTime: Infinity }).subscribe(() => {})()
    const spy = invalidated()
    s.drop()
    vi.advanceTimersByTime(backoffDelay(0, 0.5))
    last().open()
    expect(sawKey(spy, keys.messagesAll)).toBe(true)
    release()
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.messages('c2'))).toBeDefined())
    await vi.advanceTimersByTimeAsync(0)
    expect(spy.mock.calls.filter((c) => (c[0] as { exact?: boolean }).exact).length).toBe(0)
  })
})
