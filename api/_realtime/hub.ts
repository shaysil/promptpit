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
import { audienceFor, REALTIME, resolveAudience, type Audience } from '../../shared/rules/realtime.ts'
import type { ServerEvent } from '../../shared/realtime/events.ts'
import type { Publisher } from './publisher.ts'

/** The close codes the hub sends. 4001 and 4003 tell the client to stop reconnecting and to refetch the session. */
export const WS_CLOSE = {
  /** The session ended: sign-out, password change, admin reset, or `expiresAt` reached. */
  sessionEnded: 4001,
  /** The person was blocked. */
  blocked: 4003,
  /** Too many sockets for one person (`REALTIME.maxSocketsPerUser`). */
  tooMany: 1008,
  /** The server is shutting down. */
  goingAway: 1001,
  /** A write to the socket failed. */
  failed: 1011,
} as const

/** The part of a socket the hub uses. `server/realtime.ts` adapts the library socket to it. */
export interface SocketLike {
  send(data: string): void
  close(code: number, reason?: string): void
}

type MaybePromise<T> = T | Promise<T>

/** The database reads behind the caches. They run only on a miss. */
export interface HubLoaders {
  /** The ACTIVE members of a conversation (not former members). */
  members(conversationId: ID): MaybePromise<Iterable<ID>>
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
   */
  add(userId: ID, sessionId: string, socket: SocketLike, expiresAt: Date | number): void
  /** Forgets a socket (call it from the close event too). The last socket of a person publishes `presence` offline. Idempotent. */
  remove(socket: SocketLike): void
  /** Notes that the socket was heard from just now (a protocol pong, any frame). Feeds `onlineFriends`. */
  touch(socket: SocketLike): void
  /** Whether the person is an active member of the conversation (for `typing` frames). */
  isMember(userId: ID, conversationId: ID): Promise<boolean>
  /** The friends of a person who are online (a socket heard within `REALTIME.presenceMs`), when both have "Show when I'm online" on. */
  onlineFriends(userId: ID): Promise<ID[]>
  /** The number of open sockets. */
  size(): number
  /** Closes every socket (server shutdown, tests). */
  closeAll(code?: number): void
  /** Replaces the loaders and forgets everything cached. The hub starts with loaders that know nobody. */
  setLoaders(loaders: HubLoaders): void
  /** Resolves when every event published so far has been delivered or dropped. */
  idle(): Promise<void>
}

const MAX_TIMER_MS = 2 ** 31 - 1
const SETTLE_ROUNDS = 4

// The error name only: a driver error can hold SQL or row values (the same rule as `logFailure` in server/adapter.ts).
function logFailure(what: string, error: unknown): void {
  console.error(`[realtime] ${what} failed (${error instanceof Error ? error.name : typeof error})`)
}

/** A keyed cache that loads on a miss. Concurrent misses share one load; `invalidate` also drops a load in flight. */
class Memo<V> {
  private values = new Map<ID, V>()
  private loading = new Map<ID, Promise<V>>()

  private load: (key: ID) => MaybePromise<V>

  constructor(load: (key: ID) => MaybePromise<V>) {
    this.load = load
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
          this.values.set(key, value)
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

  invalidate(key: ID): void {
    this.values.delete(key)
    this.loading.delete(key)
  }

  clear(): void {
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

/** Creates a hub. `now` is injected so tests control the presence window. */
export function createHub(initial: HubLoaders, now: () => number = () => Date.now()): Hub {
  let loaders = initial
  const members = new Memo<readonly ID[]>(async (id) => [...(await loaders.members(id))])
  const friends = new Memo<readonly ID[]>(async (id) => [...(await loaders.friends(id))])
  const showsOnline = new Memo<boolean>((id) => loaders.showsOnline(id))
  // Read for people with a socket only; forgotten when their last socket goes.
  const blocked = new Memo<boolean>((id) => loaders.blocked(id))

  const conns = new Map<SocketLike, Conn>()
  const byUser = new Map<ID, Set<SocketLike>>()

  let queued = 0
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

  function shut(socket: SocketLike, code: number, reason: string): void {
    drop(socket)
    try {
      socket.close(code, reason)
    } catch (error) {
      logFailure('close', error)
    }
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
  function missing(a: Audience): Promise<unknown>[] {
    const loads: Promise<unknown>[] = []
    let candidates: Iterable<ID>
    switch (a.kind) {
      case 'members': {
        const list = members.get(a.conversationId)
        if (!list) return [members.ensure(a.conversationId)]
        candidates = list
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

  /** Waits until `a` resolves from memory (an invalidation during a load may need another round). False when it gave up. */
  async function settle(a: Audience): Promise<boolean> {
    for (let i = 0; i < SETTLE_ROUNDS; i++) {
      const loads = missing(a)
      if (loads.length === 0) return true
      await Promise.all(loads)
    }
    return missing(a).length === 0
  }

  function fanOut(e: ServerEvent, a: Audience): void {
    const ctx = {
      members: (id: ID) => members.get(id) ?? [],
      friends: (id: ID) => friends.get(id) ?? [],
      showsOnline: (id: ID) => showsOnline.get(id) ?? false,
      connected: () => byUser.keys(),
      // An unknown block state counts as blocked.
      blocked: (id: ID) => blocked.get(id) ?? true,
    }
    const text = JSON.stringify(e)
    for (const id of resolveAudience(a, ctx)) {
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
          if (await settle(a)) fanOut(e, a)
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
      blocked.invalidate(userId)
      for (const socket of [...(byUser.get(userId) ?? [])]) shut(socket, code, 'closed by the server')
    },

    closeSession(sessionId) {
      for (const [socket, c] of [...conns]) {
        if (c.sessionId === sessionId) shut(socket, WS_CLOSE.sessionEnded, 'session ended')
      }
    },

    add(userId, sessionId, socket, expiresAt) {
      const expires = expiresAt instanceof Date ? expiresAt.getTime() : expiresAt
      if (expires <= now()) {
        socket.close(WS_CLOSE.sessionEnded, 'session ended')
        return
      }
      const own = byUser.get(userId)
      if (own && own.size >= REALTIME.maxSocketsPerUser) {
        socket.close(WS_CLOSE.tooMany, 'too many connections')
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
      return (await members.ensure(conversationId)).includes(userId)
    },

    async onlineFriends(userId) {
      const [mine, list] = await Promise.all([showsOnline.ensure(userId), friends.ensure(userId)])
      if (!mine) return []
      const t = now()
      const live = list.filter((id) =>
        [...(byUser.get(id) ?? [])].some((s) => {
          const c = conns.get(s)
          return c !== undefined && t - c.lastSeen <= REALTIME.presenceMs
        }),
      )
      const shown = await Promise.all(live.map((id) => showsOnline.ensure(id)))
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

    async idle() {
      while (queued > 0) await tail
    },
  }
  return hub
}

const KEY = Symbol.for('promptpit.realtime')

/** What an unconfigured hub knows: nobody. `setLoaders` replaces it (RC.9 wires the database loaders). */
const emptyLoaders: HubLoaders = {
  members: () => [],
  friends: () => [],
  showsOnline: () => false,
  blocked: () => false,
}

/**
 * The one hub of the process. It lives on `globalThis` because the dev bridge loads modules with `ssrLoadModule`, which
 * can evaluate this file twice (RC ruling 14): both copies must reach the same sockets.
 */
export function getHub(): Hub {
  const g = globalThis as { [KEY]?: Hub }
  return (g[KEY] ??= createHub(emptyLoaders))
}
