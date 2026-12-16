// The live socket of one tab (RC-spec "Client", PLAN RC.11). It is the only browser code that opens a WebSocket. It keeps the
// connection state, reconnects with `backoffDelay`, checks the link with a JSON ping, applies each server event to the
// TanStack Query cache and catches up after every reopen. Events only ever call `setQueryData` or `invalidateQueries`;
// writes stay HTTP. While the socket is open the polling of the live queries is off (`useLive`, hooks.ts).
import type { QueryClient } from '@tanstack/react-query'
import { CHAT_ROUTES, type MessageWire } from '@shared/chat-api.ts'
import { serverEventSchema, type ClientFrame, type ServerEvent } from '@shared/realtime/events.ts'
import { REALTIME, WS_CLOSE, backoffDelay } from '@shared/rules/realtime.ts'
import { request } from './http/client'
import { keys, patchPost, withTopReactions } from './http/keys'
import { ownLikes } from './http/own-likes'
import { mergeMessages, messagePageSchema, registry, type MessagesCache } from './realtime-cache'

// Not loaded with the feed (provider.tsx imports this module once someone is signed in, SPEC §10.2); what the chat code
// needs at once lives in realtime-cache.ts and is re-exported here.
export { mergeMessages, realtimeOf, socketUrl, type MessagesCache } from './realtime-cache'

export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed'

/** The part of the browser socket this module uses; tests pass a fake. */
export interface SocketLike {
  onopen: ((event: unknown) => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((event: { code: number }) => void) | null
  onerror: ((event: unknown) => void) | null
  send(data: string): void
  close(code?: number, reason?: string): void
}

export interface Realtime {
  start(): void
  /** Closes the socket and stops reconnecting. `start()` may run again. */
  stop(): void
  state(): ConnectionState
  /** Called on every state change; returns the unsubscribe. */
  subscribe(fn: () => void): () => void
  /** Sends a typing signal, at most one every `REALTIME.typingSendMs` for each conversation. */
  sendTyping(conversationId: string): void
  /** Called on every open, the first included; returns the unsubscribe. */
  onOpen(fn: () => void): () => void
}

export interface RealtimeOptions {
  queryClient: QueryClient
  /** The `ws:` or `wss:` URL of `/api/ws` (see `socketUrl`). */
  url: string
  /** The signed-in person: their own `post.counts`, `comment.changed` and `feed.posted` are ignored. */
  me: string
  /** Makes the socket; tests pass a fake. Defaults to the browser socket. */
  socket?: (url: string) => SocketLike
  /** A number in [0, 1] for the backoff jitter. Defaults to `Math.random`. */
  random?: () => number
  /** Reads the catch-up pages. Defaults to the global fetch. */
  fetch?: typeof fetch
  now?: () => number
  /** The server ended the session (4001) or blocked the person (4003): the caller makes the next session read fresh. */
  onSessionEnded?: () => void
  /**
   * The session was read again after such a close. Return true when the same person is still signed in: the socket then
   * starts again (and, having been open before, catches up on its first open).
   */
  onSessionRead?: () => boolean
}

/** A connection that has not opened by then is dropped and tried again. */
const CONNECT_TIMEOUT_MS = 10_000

/** A catch-up that never ends (a server that keeps saying `hasMore`) stops after this many pages. */
const CATCH_UP_PAGES = 50

const KNOWN: Record<ServerEvent['t'], true> = {
  'message.new': true,
  'message.edited': true,
  'message.deleted': true,
  'conversation.changed': true,
  read: true,
  typing: true,
  presence: true,
  'alert.changed': true,
  'feed.posted': true,
  'post.counts': true,
  'comment.changed': true,
  'listing.changed': true,
  pong: true,
}

function patchMessages(queryClient: QueryClient, conversationId: string, patch: (items: MessageWire[]) => MessageWire[]): void {
  queryClient.setQueryData<MessagesCache>(keys.messages(conversationId), (cache) => cache && { ...cache, items: patch(cache.items) })
}

/**
 * A live message into a cached thread. An edit only replaces a message that is there. A new message is added only when the
 * cache reaches the newest end: with older pages still unread, one older than what is cached would leave a hole.
 */
function placeMessage(queryClient: QueryClient, message: MessageWire, insert: boolean): void {
  queryClient.setQueryData<MessagesCache>(keys.messages(message.conversationId), (cache) => {
    if (!cache) return cache
    const there = cache.items.some((m) => m.id === message.id || (m.clientId !== '' && m.clientId === message.clientId))
    const first = cache.items[0]
    if (!there && !(insert && (!cache.hasMore || !first || message.id > first.id))) return cache
    return { ...cache, items: mergeMessages(cache.items, [message]) }
  })
}

/** The conversation id a frame names, for a frame that does not parse. */
function conversationOf(frame: unknown): string | undefined {
  if (typeof frame !== 'object' || frame === null) return undefined
  const f = frame as { conversationId?: unknown; message?: unknown }
  if (typeof f.conversationId === 'string' && f.conversationId) return f.conversationId
  const m = f.message
  if (typeof m === 'object' && m !== null && typeof (m as { conversationId?: unknown }).conversationId === 'string') {
    return (m as { conversationId: string }).conversationId || undefined
  }
  return undefined
}

export function createRealtime(o: RealtimeOptions): Realtime {
  const { queryClient, me } = o
  const random = o.random ?? Math.random
  const now = o.now ?? Date.now
  const make = o.socket ?? ((url: string): SocketLike => new WebSocket(url) as unknown as SocketLike)

  let state: ConnectionState = 'closed'
  let wanted = false
  let socket: SocketLike | undefined
  let attempt = 0
  let opens = 0
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let pingTimer: ReturnType<typeof setInterval> | undefined
  let pongTimer: ReturnType<typeof setTimeout> | undefined
  let connectTimer: ReturnType<typeof setTimeout> | undefined
  /** Counts session-ended closes and stops, so a late session read cannot restart a socket that was stopped meanwhile. */
  let endGen = 0
  let catchUpRun = 0
  const lastTyping = new Map<string, number>()
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const listeners = new Set<() => void>()
  const openListeners = new Set<() => void>()

  const setState = (next: ConnectionState) => {
    if (state === next) return
    state = next
    for (const fn of [...listeners]) fn()
  }

  const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
  const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false

  /** Query hashes that wait for their first fetch to settle so that they read again once (see `invalidate`). */
  const rereads = new Set<string>()

  /**
   * Marks the queries of `queryKey` stale and reads the active ones again. A query with no data whose first fetch is still
   * in flight is the exception in TanStack Query: a refetch (even with `cancelRefetch`) joins that fetch, so the answer it
   * gets may predate the event and nothing corrects it while the socket keeps polling off. For those, read once more
   * after the first fetch settles.
   */
  const invalidate = (queryKey: readonly unknown[], refetchType?: 'none') => {
    const firstFetches =
      refetchType === 'none'
        ? []
        : queryClient
            .getQueryCache()
            .findAll({ queryKey })
            .filter((q) => q.state.data === undefined && q.state.fetchStatus === 'fetching' && !rereads.has(q.queryHash))
    for (const q of firstFetches) rereads.add(q.queryHash)
    void queryClient.invalidateQueries({ queryKey, ...(refetchType ? { refetchType } : {}) })
    for (const q of firstFetches) {
      // The query's own fetch, not the refetch above: an inactive query is not refetched, so that promise settles at once.
      // `cancelRefetch: false` joins the fetch in flight (it never starts one here, as it was seen fetching a moment ago).
      void q
        .fetch(undefined, { cancelRefetch: false })
        .catch(() => {})
        .then(() => {
          rereads.delete(q.queryHash)
          return queryClient.invalidateQueries({ queryKey: q.queryKey, exact: true })
        })
    }
  }

  // --- The effect of each event on the cache -----------------------------------------------------------------------

  const dropTyping = (conversationId: string, userId: string) => {
    const timerKey = `${conversationId}\u0000${userId}`
    const timer = typingTimers.get(timerKey)
    if (timer !== undefined) clearTimeout(timer)
    typingTimers.delete(timerKey)
    queryClient.setQueryData<string[]>(keys.typing(conversationId), (ids) => (ids ?? []).filter((id) => id !== userId))
  }

  const messagesChanged = () => {
    invalidate(keys.conversationList)
    invalidate(keys.chatUnread)
  }

  const apply = (event: ServerEvent) => {
    switch (event.t) {
      case 'message.new':
      case 'message.edited': {
        const { message } = event
        placeMessage(queryClient, message, event.t === 'message.new')
        // The sender has stopped typing.
        if (event.t === 'message.new' && message.authorId) dropTyping(message.conversationId, message.authorId)
        messagesChanged()
        return
      }
      case 'message.deleted': {
        const deletedAt = new Date(now()).toISOString()
        patchMessages(queryClient, event.conversationId, (items) =>
          items.map((m) =>
            m.id === event.id
              ? { id: m.id, conversationId: m.conversationId, ...(m.authorId ? { authorId: m.authorId } : {}), clientId: m.clientId, images: [], createdAt: m.createdAt, deletedAt }
              : m,
          ),
        )
        messagesChanged()
        return
      }
      case 'conversation.changed':
        // Members, name, mute or read state: the person may now see more (or less) of this conversation.
        invalidate(keys.conversations)
        invalidate(keys.messages(event.conversationId))
        invalidate(keys.chatUnread)
        return
      case 'read':
        invalidate(keys.conversation(event.conversationId))
        if (event.userId === me) {
          invalidate(keys.conversationList)
          invalidate(keys.chatUnread)
        }
        return
      case 'typing': {
        if (event.userId === me) return
        const { conversationId, userId } = event
        const timerKey = `${conversationId}\u0000${userId}`
        const old = typingTimers.get(timerKey)
        if (old !== undefined) clearTimeout(old)
        queryClient.setQueryData<string[]>(keys.typing(conversationId), (ids) => (ids?.includes(userId) ? ids : [...(ids ?? []), userId]))
        typingTimers.set(
          timerKey,
          setTimeout(() => dropTyping(conversationId, userId), REALTIME.typingExpireMs),
        )
        return
      }
      case 'presence':
        // Without a cached list there is nothing to patch: the next read (or the open, below) brings the whole list.
        queryClient.setQueryData<string[]>(keys.presence, (online) => {
          if (!online) return online
          const rest = online.filter((id) => id !== event.userId)
          return event.online ? [...rest, event.userId] : rest
        })
        return
      case 'alert.changed':
        // A value and a hint: two writes close together can arrive out of order, so the count is read again too.
        queryClient.setQueryData<number>(keys.unread, event.unread)
        invalidate(keys.notifications)
        invalidate(keys.incoming)
        return
      case 'feed.posted':
        if (event.authorId !== me) invalidate(keys.feedHeads)
        return
      case 'post.counts':
        // Our own echo is ignored while this tab has the change in hand; the same person's other tab or device is applied.
        if (event.actorId === me && ownLikes.active(queryClient, event.postId)) return
        patchPost(queryClient, event.postId, (post) =>
          withTopReactions({ ...post, likeCount: event.likeCount, commentCount: event.commentCount }, event.reactions),
        )
        return
      case 'comment.changed':
        if (event.actorId !== me) invalidate(keys.commentsOf(event.postId))
        return
      case 'listing.changed':
        // The event names nobody and the server does not send it to the actor, so there is no own event to ignore.
        invalidate(keys.listing(event.postId))
        // The "In the market" chip of the post (its page now, the feeds and profiles when next shown).
        invalidate(keys.post(event.postId))
        invalidate(keys.feeds, 'none')
        invalidate(keys.userPostsAll, 'none')
        invalidate(keys.listingRatings(event.postId))
        invalidate(keys.marketPopular)
        // The lists are many pages long: they read again when they are next shown, not under the person's finger.
        invalidate(keys.marketLists, 'none')
        return
      case 'pong':
        return
    }
  }

  const receive = (data: unknown) => {
    if (typeof data !== 'string') return
    let frame: unknown
    try {
      frame = JSON.parse(data)
    } catch {
      return
    }
    // Any frame shows the link is alive.
    if (pongTimer !== undefined) {
      clearTimeout(pongTimer)
      pongTimer = undefined
    }
    const parsed = serverEventSchema.safeParse(frame)
    if (parsed.success) {
      apply(parsed.data)
      return
    }
    // A known kind that does not parse (a newer server added a value): read the conversation again. An unknown kind is ignored.
    const t = typeof frame === 'object' && frame !== null ? (frame as { t?: unknown }).t : undefined
    if (typeof t === 'string' && Object.hasOwn(KNOWN, t)) {
      const conversationId = conversationOf(frame)
      if (conversationId) {
        invalidate(keys.messages(conversationId))
        messagesChanged()
      }
    }
  }

  // --- Catch-up after a reopen -------------------------------------------------------------------------------------

  const fetchAfter = (conversationId: string, after: string) =>
    request('GET', CHAT_ROUTES.messages(conversationId, { after }), {
      schema: messagePageSchema,
      ...(o.fetch ? { fetch: o.fetch } : {}),
    })

  /**
   * Reads every message after the newest one cached when the catch-up began, page by page (the cursor is the last id of each
   * page read, never the cache: a live message that lands meanwhile must not move it), then reads the newest page again so
   * an edit or a delete made while the link was down shows too.
   */
  const catchUpThread = async (conversationId: string, run: number) => {
    const key = keys.messages(conversationId)
    try {
      let cursor = queryClient.getQueryData<MessagesCache>(key)?.items.at(-1)?.id
      // Nothing to continue from: read the thread again.
      if (cursor === undefined) return invalidate(key)
      for (let page = 0; page < CATCH_UP_PAGES; page++) {
        const next = await fetchAfter(conversationId, cursor)
        if (run !== catchUpRun) return
        patchMessages(queryClient, conversationId, (items) => mergeMessages(items, next.items))
        const last = next.items.at(-1)
        if (!next.hasMore || !last) break
        cursor = last.id
      }
      // The end, or the page cap: either way the newest page is read again.
      invalidate(key)
    } catch {
      if (run === catchUpRun) invalidate(key)
    }
  }

  /** What polling would have read: the queries a missed event leaves stale. */
  const refreshPolled = (list: readonly unknown[]) => {
    invalidate(list)
    invalidate(keys.notifications)
    invalidate(keys.incoming)
    invalidate(keys.feedHeads)
    invalidate(keys.chatUnread)
  }

  const catchUp = () => {
    const run = ++catchUpRun
    const cache = queryClient.getQueryCache()
    // Threads nobody is looking at are read again when they are next opened.
    invalidate(keys.messagesAll, 'none')
    for (const query of cache.findAll({ queryKey: keys.messagesAll, type: 'active' })) {
      const conversationId = query.queryKey[1]
      if (typeof conversationId === 'string') void catchUpThread(conversationId, run)
    }
    refreshPolled(keys.conversations)
    // What a missed `listing.changed` leaves stale. Polling reads the open listing and Popular; the lists read when shown.
    invalidate(keys.listings)
    invalidate(keys.listingRatingsAll)
    invalidate(keys.marketPopular)
    invalidate(keys.marketLists, 'none')
  }

  // --- The connection ----------------------------------------------------------------------------------------------

  const clearConnect = () => {
    if (connectTimer !== undefined) clearTimeout(connectTimer)
    connectTimer = undefined
  }

  const clearLink = () => {
    clearConnect()
    if (pingTimer !== undefined) clearInterval(pingTimer)
    if (pongTimer !== undefined) clearTimeout(pongTimer)
    pingTimer = pongTimer = undefined
  }

  const clearRetry = () => {
    if (retryTimer !== undefined) clearTimeout(retryTimer)
    retryTimer = undefined
  }

  const detach = (s: SocketLike) => {
    s.onopen = s.onmessage = s.onclose = s.onerror = null
  }

  const sendFrame = (frame: ClientFrame) => {
    try {
      socket?.send(JSON.stringify(frame))
    } catch {
      // A socket that cannot send is closing; its close event schedules the reconnect.
    }
  }

  const heartbeat = () => {
    pingTimer = setInterval(() => {
      sendFrame({ t: 'ping' })
      if (pongTimer !== undefined) return
      pongTimer = setTimeout(() => {
        pongTimer = undefined
        // No answer: the link is dead. Do not wait for the close handshake.
        const dead = socket
        if (!dead) return
        detach(dead)
        try {
          dead.close(4000, 'no pong')
        } catch {
          // Already gone.
        }
        closed(undefined)
      }, REALTIME.pongWaitMs)
    }, REALTIME.pingMs)
  }

  const connect = () => {
    clearRetry()
    if (!wanted || socket) return
    const s = make(o.url)
    socket = s
    // A connection that never opens or fails (a dead network) is dropped and tried again.
    connectTimer = setTimeout(() => {
      connectTimer = undefined
      if (socket !== s) return
      detach(s)
      try {
        s.close(4000, 'connect timeout')
      } catch {
        // Already gone.
      }
      closed(undefined)
    }, CONNECT_TIMEOUT_MS)
    s.onopen = () => {
      if (socket !== s) return
      clearConnect()
      attempt = 0
      opens++
      setState('open')
      heartbeat()
      // The hub sends no current presence to a new socket (RC.5): read it on every open, the first too.
      invalidate(keys.presence)
      // Between the first request and the hub registering the socket an event can be missed: read what polling would.
      if (opens > 1) catchUp()
      else refreshPolled(keys.conversationList)
      for (const fn of [...openListeners]) fn()
    }
    s.onmessage = (event) => {
      if (socket === s) receive(event.data)
    }
    s.onerror = () => {
      // The close event follows and does the work.
    }
    s.onclose = (event) => {
      if (socket !== s) return
      detach(s)
      closed(event.code)
    }
  }

  const schedule = () => {
    clearRetry()
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      // A hidden or offline tab does not reconnect; `visible` or `online` does it at once.
      // No timer is left: the state stays `reconnecting` and `wake` connects.
      if (hidden() || offline()) return
      connect()
    }, backoffDelay(attempt++, random()))
  }

  /** The socket ended, by the server, the network or a missed pong. */
  const closed = (code: number | undefined) => {
    clearLink()
    socket = undefined
    if (!wanted) return
    if (code === WS_CLOSE.sessionEnded || code === WS_CLOSE.blocked) {
      wanted = false
      clearRetry()
      unlisten()
      setState('closed')
      // Signed out, blocked, or only a password change or an expiry: read the session again. The same person still signed in
      // gets a new socket (that one catches up on its first open); the caller stops us when the person went.
      const gen = ++endGen
      o.onSessionEnded?.()
      void queryClient
        .invalidateQueries({ queryKey: keys.session })
        .catch(() => {})
        .then(() => {
          if (gen === endGen && !wanted && o.onSessionRead?.() === true) api.start()
        })
      return
    }
    setState('reconnecting')
    schedule()
  }

  const wake = () => {
    if (!wanted || socket || state !== 'reconnecting') return
    if (hidden() || offline()) return
    connect()
  }

  const onVisibility = () => {
    if (!hidden()) wake()
  }

  const unlisten = () => {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    if (typeof window !== 'undefined') window.removeEventListener('online', wake)
  }

  const api: Realtime = {
    start() {
      if (wanted) return
      wanted = true
      attempt = 0
      registry.set(queryClient, api)
      setState('connecting')
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      if (typeof window !== 'undefined') window.addEventListener('online', wake)
      connect()
    },
    stop() {
      wanted = false
      endGen++
      if (registry.get(queryClient) === api) registry.delete(queryClient)
      clearRetry()
      clearLink()
      catchUpRun++
      unlisten()
      const s = socket
      socket = undefined
      if (s) {
        detach(s)
        try {
          s.close(1000, 'stop')
        } catch {
          // Already gone.
        }
      }
      for (const timer of typingTimers.values()) clearTimeout(timer)
      typingTimers.clear()
      lastTyping.clear()
      setState('closed')
    },
    state: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    sendTyping(conversationId) {
      if (state !== 'open') return
      const at = now()
      const last = lastTyping.get(conversationId)
      if (last !== undefined && at - last < REALTIME.typingSendMs) return
      lastTyping.set(conversationId, at)
      sendFrame({ t: 'typing', conversationId })
    },
    onOpen(fn) {
      openListeners.add(fn)
      return () => void openListeners.delete(fn)
    },
  }
  return api
}
