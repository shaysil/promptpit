// The live socket of one tab (RC-spec "Client", PLAN RC.11). It is the only browser code that opens a WebSocket. It keeps the
// connection state, reconnects with `backoffDelay`, checks the link with a JSON ping, applies each server event to the
// TanStack Query cache and catches up after every reopen. Events only ever call `setQueryData` or `invalidateQueries`;
// writes stay HTTP. While the socket is open the polling of the live queries is off (`useLive`, hooks.ts).
import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { CHAT_ROUTES, messageWireSchema, type MessageWire } from '@shared/chat-api.ts'
import { serverEventSchema, type ClientFrame, type ServerEvent } from '@shared/realtime/events.ts'
import { REALTIME, WS_CLOSE, backoffDelay } from '@shared/rules/realtime.ts'
import { request } from './http/client'
import { keys, patchPost } from './http/keys'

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
}

/** `ws://` or `wss://` for the page's own origin and `/api/ws`. */
export function socketUrl(location: Pick<Location, 'protocol' | 'host'>): string {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/ws`
}

const messagePageSchema = z.object({ items: z.array(messageWireSchema), hasMore: z.boolean() })
export type MessagesCache = z.infer<typeof messagePageSchema>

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
  pong: true,
}

/**
 * The messages of one conversation as cached under `keys.messages(id)`: oldest first, `hasMore` = older ones remain.
 * Puts `incoming` in by `id` or `clientId` (a repeat or an echo of our own send replaces, never doubles) and keeps the order.
 */
export function mergeMessages(items: readonly MessageWire[], incoming: readonly MessageWire[]): MessageWire[] {
  const out = [...items]
  for (const message of incoming) {
    const at = out.findIndex((m) => m.id === message.id || (m.clientId !== '' && m.clientId === message.clientId))
    if (at >= 0) {
      out[at] = message
      continue
    }
    let i = out.length
    while (i > 0 && out[i - 1]!.id > message.id) i--
    out.splice(i, 0, message)
  }
  return out
}

function patchMessages(queryClient: QueryClient, conversationId: string, patch: (items: MessageWire[]) => MessageWire[]): void {
  queryClient.setQueryData<MessagesCache>(keys.messages(conversationId), (cache) => cache && { ...cache, items: patch(cache.items) })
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

  const invalidate = (queryKey: readonly unknown[], refetchType?: 'none') =>
    void queryClient.invalidateQueries({ queryKey, ...(refetchType ? { refetchType } : {}) })

  // --- The effect of each event on the cache -----------------------------------------------------------------------

  const dropTyping = (conversationId: string, userId: string) => {
    const timerKey = `${conversationId}\u0000${userId}`
    const timer = typingTimers.get(timerKey)
    if (timer !== undefined) clearTimeout(timer)
    typingTimers.delete(timerKey)
    queryClient.setQueryData<string[]>(keys.typing(conversationId), (ids) => (ids ?? []).filter((id) => id !== userId))
  }

  const messagesChanged = (conversationId: string) => {
    invalidate(keys.conversationList)
    invalidate(keys.chatUnread)
    invalidate(keys.conversation(conversationId))
  }

  const apply = (event: ServerEvent) => {
    switch (event.t) {
      case 'message.new':
      case 'message.edited': {
        const { message } = event
        patchMessages(queryClient, message.conversationId, (items) => mergeMessages(items, [message]))
        // The sender has stopped typing.
        if (event.t === 'message.new' && message.authorId) dropTyping(message.conversationId, message.authorId)
        messagesChanged(message.conversationId)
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
        messagesChanged(event.conversationId)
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
        if (event.actorId === me) return
        patchPost(queryClient, event.postId, (post) => ({ ...post, likeCount: event.likeCount, commentCount: event.commentCount }))
        return
      case 'comment.changed':
        if (event.actorId !== me) invalidate(keys.commentsOf(event.postId))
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
        messagesChanged(conversationId)
      }
    }
  }

  // --- Catch-up after a reopen -------------------------------------------------------------------------------------

  const fetchAfter = (conversationId: string, after: string) =>
    request('GET', CHAT_ROUTES.messages(conversationId, { after }), {
      schema: messagePageSchema,
      ...(o.fetch ? { fetch: o.fetch } : {}),
    })

  /** Reads every message after the newest cached one, page by page, for one open thread. */
  const catchUpThread = async (conversationId: string, run: number) => {
    const key = keys.messages(conversationId)
    try {
      for (let page = 0; page < CATCH_UP_PAGES; page++) {
        const cache = queryClient.getQueryData<MessagesCache>(key)
        const newest = cache?.items.at(-1)
        // Nothing to continue from: read the thread again.
        if (!newest) return invalidate(key)
        const next = await fetchAfter(conversationId, newest.id)
        if (run !== catchUpRun) return
        patchMessages(queryClient, conversationId, (items) => mergeMessages(items, next.items))
        if (!next.hasMore || next.items.length === 0) return
      }
    } catch {
      if (run === catchUpRun) invalidate(key)
    }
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
    invalidate(keys.conversations)
    invalidate(keys.notifications)
    invalidate(keys.incoming)
    invalidate(keys.feedHeads)
    invalidate(keys.chatUnread)
  }

  // --- The connection ----------------------------------------------------------------------------------------------

  const clearLink = () => {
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
    s.onopen = () => {
      if (socket !== s) return
      attempt = 0
      opens++
      setState('open')
      heartbeat()
      // The hub sends no current presence to a new socket (RC.5): read it on every open, the first too.
      invalidate(keys.presence)
      if (opens > 1) catchUp()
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
      // The person is signed out or blocked: read the session again; the provider stops and starts us by what it says.
      o.onSessionEnded?.()
      void queryClient.invalidateQueries({ queryKey: keys.session })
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

  return {
    start() {
      if (wanted) return
      wanted = true
      attempt = 0
      opens = 0
      setState('connecting')
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      if (typeof window !== 'undefined') window.addEventListener('online', wake)
      connect()
    },
    stop() {
      wanted = false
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
}
