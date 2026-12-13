// The in-process realtime hub (RC-spec "Hub", PLAN RC.5). One Node process holds every open socket in memory and fans each
// event out to the people `resolveAudience` names. It knows sockets only through `SocketLike`; the library that makes them
// is `server/realtime.ts` (RC.9), so nothing here imports it or touches the network or the database.
//
// What the hub reads from the database, through `HubLoaders`, and only on a cache miss (RC ruling 4): the active members of
// a conversation, the friends of a person, their "Show when I'm online" setting and whether the person is blocked. A cache
// entry stays until the repository invalidates it (`invalidateConversation`, `invalidateUser`, always BEFORE the event of
// the same write, see `Outbox.flush`) or, for `blocked`, until the person has no socket left. A load that was running when
// its key was invalidated is not stored, so a stale list can never outlive an invalidation.
import type { ID } from '../../shared/domain/types.ts'
import { visibleIn } from '../../shared/rules/chat.ts'
import { audienceFor, REALTIME, resolveAudience, WS_CLOSE, type Audience } from '../../shared/rules/realtime.ts'
import type { ServerEvent } from '../../shared/realtime/events.ts'
import type { Publisher } from './publisher.ts'

export { WS_CLOSE }

/** The part of a socket the hub uses. `server/realtime.ts` adapts the library socket to it. */
export interface SocketLike {
  send(data: string): void
  close(code: number, reason?: string): void
}

type MaybePromise<T> = T | Promise<T>

/** An active member and when the current membership began: a message made before it is not theirs to receive. */
export interface HubMember {
  userId: ID
  joinedAt: string
}

/** The database reads behind the caches. They run only on a miss. */
export interface HubLoaders {
  /** The ACTIVE members of a conversation (not former members), each with the start of the current membership (ISO time). */
  members(conversationId: ID): MaybePromise<Iterable<HubMember>>
  /** All friends of a person, whether or not they show presence. */
  friends(userId: ID): MaybePromise<Iterable<ID>>
  /** `profiles.show_online` of a person. */
  showsOnline(userId: ID): MaybePromise<boolean>
  /** Whether the person is blocked (admin block). */
  blocked(userId: ID): MaybePromise<boolean>
}

export interface Hub extends Publisher {
  /**
   * Registers a socket of a signed-in person. The 11th socket of one person is closed with 1008 and not registered; a
   * session already past `expiresAt` is closed with 4001. A timer closes the socket with 4001 when `expiresAt` comes.
   * The first socket of a person publishes `presence` online.
   *
   * `checkedAt` (the hub's clock, `Date.now()` by default) is when the caller began checking the session. A `closeSession` or
   * `closeUser` that ran at or after it means the session ended while the caller was still checking: the socket is closed with
   * 4001 (or the `closeUser` code) and not registered. The hub remembers closes for `CLOSE_MEMORY_MS`.
   */
  add(userId: ID, sessionId: string, socket: SocketLike, expiresAt: Date | number, checkedAt?: number): void
  /** Forgets a socket (call it from the close event too). The last socket of a person publishes `presence` offline. Idempotent. */
  remove(socket: SocketLike): void
  /** Notes that the socket was heard from just now (a protocol pong, any frame). Feeds `onlineFriends`. */
  touch(socket: SocketLike): void
  /** Whether the person is an active member of the conversation (for `typing` frames). */
  isMember(userId: ID, conversationId: ID): Promise<boolean>
  /** The friends of a person who are online (a socket heard within `REALTIME.presenceMs`), when both have "Show when I'm online" on. */
  onlineFriends(userId: ID): Promise<ID[]>
  /** Whether the person has a socket heard within `REALTIME.presenceMs`, whatever their "Show when I'm online" setting. */
  isOnline(userId: ID): boolean
  /** The number of open sockets. */
  size(): number
  /** Closes every socket (server shutdown, tests). */
  closeAll(code?: number): void
  /** Replaces the loaders and forgets everything cached. The hub starts with loaders that know nobody. */
  setLoaders(loaders: HubLoaders): void
  /** How many entries the caches hold (tests and monitoring). */
  cacheSize(): number
  /** Resolves when every event published so far has been delivered or dropped. */
  idle(): Promise<void>
}

const MAX_TIMER_MS = 2 ** 31 - 1
/** How long a `closeSession`/`closeUser` is remembered, for an `add` whose session check began before it (a check takes milliseconds). */
const CLOSE_MEMORY_MS = 60_000
const SETTLE_ROUNDS = 4

// The error name only: a driver error can hold SQL or row values (the same rule as `logFailure` in server/adapter.ts).
function logNote(what: string, note: string): void {
  console.error(`[realtime] ${what} failed (${note})`)
}

function logFailure(what: string, error: unknown): void {
  logNote(what, error instanceof Error ? error.name : typeof error)
}

/** A keyed cache that loads on a miss. Concurrent misses share one load; `invalidate` also drops a load in flight. */
class Memo<V> {
  private values = new Map<ID, V>()
  private loading = new Map<ID, Promise<V>>()
  /** Bumped by every invalidation, so a caller can tell that what it just read may be out of date. */
  private epoch = 0
  private load: (key: ID) => MaybePromise<V>
  private keep: (value: V) => boolean

  /** `keep` false: the value is returned but not stored (an empty member list: the id may be made up by a client). */
  constructor(load: (key: ID) => MaybePromise<V>, keep: (value: V) => boolean = () => true) {
    this.load = load
    this.keep = keep
  }

  get size(): number {
    return this.values.size
  }

  get(key: ID): V | undefined {
    return this.values.get(key)
  }

  ensure(key: ID): Promise<V> {
    if (this.values.has(key)) return Promise.resolve(this.values.get(key) as V)
    const running = this.loading.get(key)
    if (running) return running
    const p = (async () => this.load(key))().then(
      (value) => {
        if (this.loading.get(key) === p) {
          this.loading.delete(key)
          if (this.keep(value)) this.values.set(key, value)
        }
        return value
      },
      (error: unknown) => {
        if (this.loading.get(key) === p) this.loading.delete(key)
        throw error
      },
    )
    this.loading.set(key, p)
    return p
  }

  /** Like `ensure`, but loads again (up to twice) when an invalidation came while it waited. */
  async current(key: ID): Promise<V> {
    let value!: V
    for (let i = 0; i < 3; i++) {
      const epoch = this.epoch
      value = await this.ensure(key)
      if (epoch === this.epoch) return value
    }
    return value
  }

  invalidate(key: ID): void {
    this.epoch++
    this.values.delete(key)
    this.loading.delete(key)
  }

  clear(): void {
    this.epoch++
    this.values.clear()
    this.loading.clear()
  }
}

interface Conn {
  userId: ID
  sessionId: string
  lastSeen: number
  expiresAt: number
  timer?: ReturnType<typeof setTimeout>
}

/** What an unconfigured hub knows: nobody, and everybody is blocked, so it sends nothing. `setLoaders` replaces it (RC.9). */
const emptyLoaders: HubLoaders = {
  members: () => [],
  friends: () => [],
  showsOnline: () => false,
  blocked: () => true,
}

/** Creates a hub. `now` is injected so tests control the presence window. */
export function createHub(initial: HubLoaders, now: () => number = () => Date.now()): Hub {
  let loaders = initial
  const members = new Memo<readonly HubMember[]>(
    async (id) => [...(await loaders.members(id))],
    (list) => list.length > 0,
  )
  const friends = new Memo<readonly ID[]>(async (id) => [...(await loaders.friends(id))])
  const showsOnline = new Memo<boolean>((id) => loaders.showsOnline(id))
  // Read for people with a socket only; forgotten when their last socket goes.
  const blocked = new Memo<boolean>((id) => loaders.blocked(id))

  const conns = new Map<SocketLike, Conn>()
  const byUser = new Map<ID, Set<SocketLike>>()
  // Recent closes, oldest first (a repeat moves its key to the end), so pruning stops at the first one still fresh.
  const closedSessions = new Map<string, number>()
  const closedUsers = new Map<ID, { at: number; code: number }>()

  function remember<V>(map: Map<string, V>, key: string, value: V, at: number): void {
    map.delete(key)
    map.set(key, value)
    for (const [k, v] of map) {
      const t = typeof v === 'number' ? v : (v as { at: number }).at
      if (at - t <= CLOSE_MEMORY_MS) break
      map.delete(k)
    }
  }

  let queued = 0
  let warnedUnconfigured = false
  let tail: Promise<void> = Promise.resolve()

  function clearTimer(c: Conn): void {
    if (c.timer !== undefined) clearTimeout(c.timer)
    c.timer = undefined
  }

  function drop(socket: SocketLike): Conn | undefined {
    const c = conns.get(socket)
    if (!c) return undefined
    conns.delete(socket)
    clearTimer(c)
    const set = byUser.get(c.userId)
    set?.delete(socket)
    if (set && set.size === 0) {
      byUser.delete(c.userId)
      blocked.invalidate(c.userId)
      hub.publish({ t: 'presence', userId: c.userId, online: false })
    }
    return c
  }

  function refuse(socket: SocketLike, code: number, reason: string): void {
    try {
      socket.close(code, reason)
    } catch (error) {
      logFailure('close', error)
    }
  }

  function shut(socket: SocketLike, code: number, reason: string): void {
    drop(socket)
    refuse(socket, code, reason)
  }

  function arm(socket: SocketLike, c: Conn): void {
    const wait = Math.max(0, c.expiresAt - now())
    c.timer = setTimeout(
      () => {
        c.timer = undefined
        if (wait > MAX_TIMER_MS) arm(socket, c)
        else shut(socket, WS_CLOSE.sessionEnded, 'session ended')
      },
      Math.min(wait, MAX_TIMER_MS),
    )
    c.timer.unref?.()
  }

  const hasSocket = (id: ID): boolean => byUser.has(id)

  /** The loads still missing before `a` can be resolved from memory. Empty when everything is cached. */
  function missing(a: Audience, known?: readonly HubMember[]): Promise<unknown>[] {
    const loads: Promise<unknown>[] = []
    let candidates: Iterable<ID>
    switch (a.kind) {
      case 'members': {
        const list = known ?? members.get(a.conversationId)
        if (!list) return [members.ensure(a.conversationId)]
        candidates = list.map((m) => m.userId)
        break
      }
      case 'user':
        candidates = [a.userId]
        break
      case 'presence': {
        const subject = showsOnline.get(a.userId)
        const list = friends.get(a.userId)
        if (subject === undefined) loads.push(showsOnline.ensure(a.userId))
        if (!list) loads.push(friends.ensure(a.userId))
        if (loads.length > 0) return loads
        if (!subject) return [] // the person hides: nobody receives it
        for (const id of list!) {
          if (hasSocket(id) && showsOnline.get(id) === undefined) loads.push(showsOnline.ensure(id))
        }
        candidates = list!
        break
      }
      case 'everyone':
        candidates = byUser.keys()
        break
    }
    for (const id of candidates) {
      if (hasSocket(id) && blocked.get(id) === undefined) loads.push(blocked.ensure(id))
    }
    return loads
  }

  /**
   * Waits until `a` resolves from memory (an invalidation during a load may need another round). `ok` is false when it
   * gave up. For a conversation it also returns the member list it read, which is kept out of the cache when empty.
   */
  async function settle(a: Audience): Promise<{ ok: boolean; known?: readonly HubMember[] }> {
    const known = a.kind === 'members' ? await members.current(a.conversationId) : undefined
    for (let i = 0; i < SETTLE_ROUNDS; i++) {
      const loads = missing(a, known)
      if (loads.length === 0) return { ok: true, known }
      await Promise.all(loads)
    }
    return { ok: missing(a, known).length === 0, known }
  }

  function fanOut(e: ServerEvent, a: Audience, known?: readonly HubMember[]): void {
    const list = a.kind === 'members' ? (known ?? members.get(a.conversationId) ?? []) : []
    // A message made before a person joined is not theirs, even when the member list was read after they were added.
    const joined = new Map(list.map((m) => [m.userId, m.joinedAt]))
    const ofMessage = e.t === 'message.new' || e.t === 'message.edited' ? e.message : undefined
    const ctx = {
      members: () => list.map((m) => m.userId),
      friends: (id: ID) => friends.get(id) ?? [],
      showsOnline: (id: ID) => showsOnline.get(id) ?? false,
      connected: () => byUser.keys(),
      // An unknown block state counts as blocked.
      blocked: (id: ID) => blocked.get(id) ?? true,
    }
    const text = JSON.stringify(e)
    for (const id of resolveAudience(a, ctx)) {
      if (ofMessage && !visibleIn([{ joinedAt: joined.get(id) ?? '' }], ofMessage.createdAt)) continue
      for (const socket of [...(byUser.get(id) ?? [])]) {
        try {
          socket.send(text)
        } catch {
          shut(socket, WS_CLOSE.failed, 'send failed')
        }
      }
    }
  }

  const hub: Hub = {
    publish(e, recipientId) {
      const a = audienceFor(e, recipientId)
      if (!a) return
      if (loaders === emptyLoaders && !warnedUnconfigured) {
        warnedUnconfigured = true
        console.error('[realtime] publish before setLoaders: the hub sends nothing until the loaders are set')
      }
      // Deliver at once when nothing is waiting and everything is cached; otherwise join the queue, so events keep their order.
      const loads = missing(a)
      if (queued === 0 && loads.length === 0) {
        fanOut(e, a)
        return
      }
      // The queued step awaits the same loads and reports a failure; this only keeps the early rejection from being "unhandled".
      for (const load of loads) load.catch(() => {})
      queued++
      tail = tail.then(async () => {
        try {
          const { ok, known } = await settle(a)
          if (ok) fanOut(e, a, known)
          else logNote('publish', 'unsettled')
        } catch (error) {
          logFailure('publish', error)
        } finally {
          queued--
        }
      })
    },

    invalidateConversation(conversationId) {
      members.invalidate(conversationId)
    },

    invalidateUser(userId) {
      friends.invalidate(userId)
      showsOnline.invalidate(userId)
      blocked.invalidate(userId)
    },

    closeUser(userId, code) {
      remember(closedUsers, userId, { at: now(), code }, now())
      blocked.invalidate(userId)
      for (const socket of [...(byUser.get(userId) ?? [])]) shut(socket, code, 'closed by the server')
    },

    closeSession(sessionId) {
      remember(closedSessions, sessionId, now(), now())
      for (const [socket, c] of [...conns]) {
        if (c.sessionId === sessionId) shut(socket, WS_CLOSE.sessionEnded, 'session ended')
      }
    },

    add(userId, sessionId, socket, expiresAt, checkedAt) {
      if (conns.has(socket)) return // already registered: a second `add` must not leak the first timer
      if (checkedAt !== undefined) {
        // A close that ran while the caller was still checking the session: the check saw a session that was ending.
        const user = closedUsers.get(userId)
        if (user && user.at >= checkedAt && now() - user.at <= CLOSE_MEMORY_MS) {
          refuse(socket, user.code, 'closed by the server')
          return
        }
        const at = closedSessions.get(sessionId)
        if (at !== undefined && at >= checkedAt && now() - at <= CLOSE_MEMORY_MS) {
          refuse(socket, WS_CLOSE.sessionEnded, 'session ended')
          return
        }
      }
      const expires = expiresAt instanceof Date ? expiresAt.getTime() : expiresAt
      if (expires <= now()) {
        refuse(socket, WS_CLOSE.sessionEnded, 'session ended')
        return
      }
      const own = byUser.get(userId)
      if (own && own.size >= REALTIME.maxSocketsPerUser) {
        refuse(socket, WS_CLOSE.tooMany, 'too many connections')
        return
      }
      const c: Conn = { userId, sessionId, lastSeen: now(), expiresAt: expires }
      conns.set(socket, c)
      arm(socket, c)
      if (own) {
        own.add(socket)
        return
      }
      byUser.set(userId, new Set([socket]))
      hub.publish({ t: 'presence', userId, online: true })
    },

    remove(socket) {
      drop(socket)
    },

    touch(socket) {
      const c = conns.get(socket)
      if (c) c.lastSeen = now()
    },

    async isMember(userId, conversationId) {
      return (await members.current(conversationId)).some((m) => m.userId === userId)
    },

    isOnline(userId) {
      const t = now()
      return [...(byUser.get(userId) ?? [])].some((s) => {
        const c = conns.get(s)
        return c !== undefined && t - c.lastSeen <= REALTIME.presenceMs
      })
    },

    async onlineFriends(userId) {
      const [mine, list] = await Promise.all([showsOnline.current(userId), friends.current(userId)])
      if (!mine) return []
      const live = list.filter((id) => hub.isOnline(id))
      const shown = await Promise.all(live.map((id) => showsOnline.current(id)))
      return live.filter((_, i) => shown[i])
    },

    size() {
      return conns.size
    },

    closeAll(code = WS_CLOSE.goingAway) {
      for (const socket of [...conns.keys()]) shut(socket, code, 'server closing')
    },

    setLoaders(next) {
      loaders = next
      members.clear()
      friends.clear()
      showsOnline.clear()
      blocked.clear()
    },

    cacheSize() {
      return members.size + friends.size + showsOnline.size + blocked.size
    },

    async idle() {
      while (queued > 0) await tail
    },
  }
  return hub
}

const KEY = Symbol.for('promptpit.realtime')



/**
 * The one hub of the process. It lives on `globalThis` because the dev bridge loads modules with `ssrLoadModule`, which
 * can evaluate this file twice (RC ruling 14): both copies must reach the same sockets.
 */
export function getHub(): Hub {
  const g = globalThis as { [KEY]?: Hub }
  return (g[KEY] ??= createHub(emptyLoaders))
}
