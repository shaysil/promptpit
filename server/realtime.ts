// The live link (PLAN RC.9, RC-spec "WebSocket"): the `/api/ws` upgrade on the one Node process, in production (`server/index.ts`) and
// in the dev bridge (`vite/api-dev-plugin.ts`). The only file that imports `ws`. It checks who is asking, then hands the socket to the
// hub (`api/_realtime/hub.ts`), which sends the events; here a socket only keeps itself alive and reads the few frames a client may send.
//
// Order at the upgrade: Origin equals the public origin (403), a session cookie (401), the session is valid (401) and not blocked (403),
// then `handleUpgrade`. Nothing reads the database after that except on a hub cache miss (RC ruling 4): sign-out, a password change,
// a block and an admin reset close sockets through the hub (`closeSession`, `closeUser`), and a timer closes a socket at its session's `expiresAt`.
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type RawData, type WebSocket } from 'ws'
import { getAuth, type Auth } from '../api/_auth/auth.ts'
import { findSession } from '../api/_auth/session.ts'
import { getHub, type Hub, type SocketLike } from '../api/_realtime/hub.ts'
import { liveHub } from '../api/_realtime/loaders.ts'
import { clientFrameSchema } from '../shared/realtime/events.ts'
import { REALTIME, WS_CLOSE } from '../shared/rules/realtime.ts'
import { logFailure, refuseUpgrade } from './adapter.ts'

export const SOCKET_PATH = '/api/ws'

/** The close code for a frame type the server does not take (a binary frame). */
const UNSUPPORTED_DATA = 1003
/** A socket that sends more than this many frames in one second is closed: a real client sends about one in ten seconds. */
const FRAME_BURST = 50
/** At most this many `typing` frames per socket per `REALTIME.typingServerMinMs`, so a socket cannot make the hub read the database at will. */
const TYPING_PER_WINDOW = 4
/** The most (person, conversation) pairs the typing throttle remembers; entries expire after `typingServerMinMs`, so this is a flood limit only. */
const MAX_THROTTLE_KEYS = 10_000
/** A socket whose unsent output passes this many bytes belongs to a client that does not read: it is cut, so one client cannot grow the 512 MB instance. */
export const MAX_BUFFERED_BYTES = 512 * 1024

export type UpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => boolean

export interface UpgradeOptions {
  /** The public origin (BETTER_AUTH_URL; in the dev bridge `http://<host>`), read per upgrade. May throw while the configuration is incomplete. */
  origin: () => string
  auth: () => Auth
  hub: Hub
}

// One socket server and one typing throttle per process, on `globalThis` like the hub: the dev bridge can evaluate this file more than once.
interface Shared {
  wss?: WebSocketServer
  typing?: TypingThrottle
  /** Hubs whose server is shutting down (`closeRealtime`): an upgrade that starts, or is still being checked, is refused with 503. */
  closing?: WeakSet<Hub>
  /** The hub each live socket was registered with: shutdown cuts only the sockets of the hub it closes. */
  owner?: WeakMap<WebSocket, Hub>
}
const SHARED = Symbol.for('promptpit.realtime.server')
const shared = (): Shared => ((globalThis as { [SHARED]?: Shared })[SHARED] ??= {})

function socketServer(): WebSocketServer {
  const s = shared()
  // No compression and a 1 KB frame limit: a larger frame closes the socket with 1009 (RC-spec "WebSocket").
  // `autoPong: false`: a client protocol ping is answered in `attach`, under the frame limit and the output cap, not for free.
  s.wss ??= new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: REALTIME.maxFrameBytes, autoPong: false })
  return s.wss
}

/**
 * At most one `typing` frame per `REALTIME.typingServerMinMs` for each (person, conversation). Entries are kept in time order (an
 * update moves its key to the end), so the expired ones are dropped from the front and the map holds only the last two seconds.
 */
export class TypingThrottle {
  private last = new Map<string, number>()

  allow(userId: string, conversationId: string, now: number): boolean {
    for (const [key, at] of this.last) {
      if (now - at < REALTIME.typingServerMinMs) break
      this.last.delete(key)
    }
    const key = `${userId}\u0000${conversationId}`
    const at = this.last.get(key)
    if (at !== undefined && now - at < REALTIME.typingServerMinMs) return false
    if (this.last.size >= MAX_THROTTLE_KEYS) return false
    this.last.delete(key)
    this.last.set(key, now)
    return true
  }

  get size(): number {
    return this.last.size
  }
}

const typingThrottle = (): TypingThrottle => (shared().typing ??= new TypingThrottle())

interface Who {
  userId: string
  sessionId: string
  expiresAt: Date
  /** When the check of the session began, for `hub.add`: a close after it means the session ended during the check. */
  checkedAt: number
}

function text(data: RawData): string {
  if (Buffer.isBuffer(data)) return data.toString('utf8')
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8')
  return Buffer.from(data).toString('utf8')
}

/** Registers `ws` with the hub and keeps it alive: protocol pings, a drop timer, the frames a client may send. */
function attach(ws: WebSocket, hub: Hub, who: Who): void {
  let closed = false
  let lastHeard = Date.now()
  let windowStart = 0
  let frames = 0
  let typingStart = 0
  let typingCount = 0
  let dropTimer: ReturnType<typeof setTimeout> | undefined

  // A client that does not read lets its output pile up in memory: past the cap the socket is cut (the same wherever the output comes from).
  const overfull = (): boolean => ws.bufferedAmount > MAX_BUFFERED_BYTES
  const cut = (): void => {
    ws.terminate()
    cleanup()
  }

  // What the hub holds and sends through. `send` refuses (and cuts the socket) before it adds to a backlog that is already too big;
  // the throw makes the hub forget the socket as well.
  const link: SocketLike = {
    send(data) {
      if (overfull()) {
        cut()
        throw new Error('output buffer full')
      }
      ws.send(data)
    },
    close: (code, reason) => ws.close(code, reason),
  }

  const heard = (): void => {
    lastHeard = Date.now()
    hub.touch(link)
  }

  // Dropped after `dropMs` without a pong or a frame. The timer is re-armed for the time that is left instead of on every frame.
  const armDrop = (wait: number): void => {
    dropTimer = setTimeout(() => {
      const left = REALTIME.dropMs - (Date.now() - lastHeard)
      if (left > 0) return armDrop(left)
      cut()
    }, wait)
    dropTimer.unref()
  }

  const pinger = setInterval(() => {
    try {
      if (overfull()) return cut()
      if (ws.readyState === ws.OPEN) ws.ping()
    } catch {
      // The socket is going away; its close event cleans up.
    }
  }, REALTIME.pingMs)
  pinger.unref()

  // Every way a socket ends (close, error, terminate) ends here: the hub forgets it, so presence goes offline.
  function cleanup(): void {
    if (closed) return
    closed = true
    clearInterval(pinger)
    clearTimeout(dropTimer)
    hub.remove(link)
  }

  /** Counts one frame of any kind; past the burst limit the socket is closed and this answers false. */
  const withinBurst = (): boolean => {
    const now = Date.now()
    if (now - windowStart >= 1000) {
      windowStart = now
      frames = 0
    }
    if (++frames <= FRAME_BURST) return true
    ws.close(WS_CLOSE.tooMany, 'too many frames')
    return false
  }

  const typing = async (conversationId: string): Promise<void> => {
    const now = Date.now()
    if (now - typingStart >= REALTIME.typingServerMinMs) {
      typingStart = now
      typingCount = 0
    }
    if (++typingCount > TYPING_PER_WINDOW) return
    if (!typingThrottle().allow(who.userId, conversationId, now)) return
    try {
      if (!(await hub.isMember(who.userId, conversationId))) return
    } catch (error) {
      logFailure('typing', error)
      return
    }
    if (closed) return
    hub.publish({ t: 'typing', conversationId, userId: who.userId })
  }

  ws.on('pong', heard)
  // The library's own answer to a client ping is off (`autoPong: false`): a ping counts as a frame, and the pong goes out only under the cap.
  ws.on('ping', () => {
    if (closed || ws.readyState !== ws.OPEN) return
    heard()
    if (!withinBurst()) return
    if (overfull()) return cut()
    ws.pong()
  })
  ws.on('close', cleanup)
  // An oversized frame ends in an error here and a 1009 close; a reset connection too. `close` follows either way.
  ws.on('error', cleanup)
  ws.on('message', (data, isBinary) => {
    if (closed || ws.readyState !== ws.OPEN) return
    if (isBinary) {
      ws.close(UNSUPPORTED_DATA, 'text only')
      return
    }
    heard()
    if (!withinBurst()) return
    let json: unknown
    try {
      json = JSON.parse(text(data))
    } catch {
      return
    }
    const frame = clientFrameSchema.safeParse(json)
    if (!frame.success) return
    if (frame.data.t === 'ping') {
      if (overfull()) return cut()
      ws.send(JSON.stringify({ t: 'pong' }))
      return
    }
    void typing(frame.data.conversationId)
  })

  armDrop(REALTIME.dropMs)
  // The 11th socket of a person, a session already over, or one that ended while it was being checked is closed here (the hub answers
  // 1008, or 4001/4003); the close event cleans up.
  ;(shared().owner ??= new WeakMap()).set(ws, hub)
  hub.add(who.userId, who.sessionId, link, who.expiresAt, who.checkedAt)
  if (ws.readyState !== ws.OPEN) cleanup()
}

async function accept(o: UpgradeOptions, req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
  let expected: string
  try {
    expected = new URL(o.origin()).origin
  } catch (error) {
    logFailure('upgrade', error)
    return refuseUpgrade(socket, 500, 'Internal Server Error')
  }
  // The browser sends Origin on every socket; a missing or `null` one is not our page.
  if (req.headers.origin !== expected) return refuseUpgrade(socket, 403, 'Forbidden')
  const cookie = req.headers.cookie
  if (!cookie) return refuseUpgrade(socket, 401, 'Unauthorized')
  const closing = (): boolean => shared().closing?.has(o.hub) === true
  if (closing()) return refuseUpgrade(socket, 503, 'Service Unavailable')

  const checkedAt = Date.now()
  const found = await findSession(new Headers({ cookie }), o.auth(), { disableRefresh: true })
  if (closing()) return refuseUpgrade(socket, 503, 'Service Unavailable')
  if (found === 'blocked') return refuseUpgrade(socket, 403, 'Forbidden')
  if (!found) return refuseUpgrade(socket, 401, 'Unauthorized')
  if (socket.destroyed) return
  const who: Who = { userId: found.user.id, sessionId: found.session.id, expiresAt: new Date(found.session.expiresAt), checkedAt }
  socketServer().handleUpgrade(req, socket, head, (ws) => attach(ws, o.hub, who))
}

/**
 * The upgrade handler: `true` when the request is for `/api/ws` (it is answered here, with a socket or an HTTP error), `false` for any other
 * path, which is left to the caller (Vite's own socket for HMR in dev, a destroy in production).
 */
export function createUpgradeHandler(o: UpgradeOptions): UpgradeHandler {
  return (req, socket, head) => {
    if ((req.url ?? '').split('?')[0] !== SOCKET_PATH) return false
    // Before the upgrade completes nothing else listens for this socket's errors.
    socket.on('error', () => {})
    accept(o, req, socket, head).catch((error: unknown) => {
      logFailure('upgrade', error)
      refuseUpgrade(socket, 500, 'Internal Server Error')
    })
    return true
  }
}

/** The handler for the real environment: Better Auth from the process, the hub of the process with its database loaders set (`liveHub`). */
export function realtimeFromEnv(origin: () => string): UpgradeHandler {
  return createUpgradeHandler({ origin, auth: getAuth, hub: liveHub() })
}

/**
 * Server shutdown: every socket gets 1001 (going away) and the client reconnects to the next instance. A socket that has not finished
 * the close handshake after `graceMs` is cut, so it cannot hold the server open.
 */
export function closeRealtime(graceMs = 2_000, hub: Hub = getHub()): void {
  // From now on an upgrade is refused (503), also one that is still checking its session (`accept`).
  const s = shared()
  ;(s.closing ??= new WeakSet<Hub>()).add(hub)
  hub.closeAll(WS_CLOSE.goingAway)
  const wss = shared().wss
  if (!wss) return
  // Only this hub's sockets: the socket server is one per process, and a timer of one shutdown must never cut a socket of another hub
  // (in tests, of a later test).
  const timer = setTimeout(() => {
    for (const client of wss.clients) if (shared().owner?.get(client) === hub) client.terminate()
  }, graceMs)
  timer.unref()
}
