// The live link end to end (PLAN RC.9, RC-spec "WebSocket", review focus 4): a real `ws` client against the real upgrade handler on a
// port of its own, with real Better Auth sessions, the real database loaders and a real hub on a test database. It is a `.db.test.ts`
// because of the database; it lives in server/ because the handler does.
import { createServer, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { setTimeout as realDelay } from 'node:timers/promises'
import { eq, desc } from 'drizzle-orm'
import { http as mswHttp, passthrough } from 'msw'
import { WebSocket } from 'ws'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { newId } from '../shared/domain/ids.ts'
import { REALTIME, WS_CLOSE } from '../shared/rules/realtime.ts'
import { conversationMembers, conversations, session, user } from '../api/_db/schema.ts'
import { dbLoaders } from '../api/_realtime/loaders.ts'
import { createHub, type Hub } from '../api/_realtime/hub.ts'
import { server as msw } from '../api/_test/setup.ts'
import { createTestDb } from '../api/_test/db.ts'
import { befriend } from '../api/_test/factories.ts'
import { signInAgain, signUpCast, type Person } from '../api/_test/cast.ts'
import { cookieOf, createTestApp, TEST_ORIGIN, type TestApp } from '../api/_test/request.ts'
import type { Auth } from '../api/_auth/auth.ts'
import { closeRealtime, createUpgradeHandler, MAX_BUFFERED_BYTES, TypingThrottle } from './realtime.ts'

type Handle = Awaited<ReturnType<typeof createTestDb>>
let handle: Handle
let app: TestApp
let hub: Hub
let http: Server
let port: number
let owner: Person, ava: Person, ben: Person, cy: Person
const clients: WebSocket[] = []
const extraServers: Server[] = []

/**
 * Holds the session check of an upgrade after it has read the session: a test sets `hold` (and `reached` to learn when the check is
 * there), does what it wants to the session, then resolves `hold`. By default nothing is held.
 */
interface Gate {
  hold: Promise<void> | undefined
  reached: (() => void) | undefined
}
const gate: Gate = { hold: undefined, reached: undefined }

function gated(real: Auth, g: Gate): Auth {
  const api = new Proxy(real.api, {
    get(target, name, receiver) {
      const value = Reflect.get(target, name, receiver) as unknown
      if (name !== 'getSession') return value
      return async (...args: unknown[]) => {
        const out = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args)
        g.reached?.()
        await g.hold
        return out
      }
    },
  })
  return new Proxy(real, { get: (target, name, receiver) => (name === 'api' ? api : Reflect.get(target, name, receiver)) })
}

/** An http server with the upgrade handler for `forHub`, on a port of its own. */
async function startServer(forHub: Hub, g: Gate = { hold: undefined, reached: undefined }): Promise<Server> {
  const handler = createUpgradeHandler({ origin: () => TEST_ORIGIN, auth: () => gated(app.auth, g), hub: forHub })
  const server = createServer()
  server.on('upgrade', (req, socket, head) => {
    if (!handler(req, socket, head)) socket.destroy()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return server
}

const portOf = (server: Server) => (server.address() as AddressInfo).port

/** The check of one upgrade is held at its session read until `release()`. */
function holdCheck(g: Gate): { reached: Promise<void>; release: () => void } {
  let release!: () => void
  g.hold = new Promise<void>((resolve) => (release = () => ((g.hold = undefined), resolve())))
  const reached = new Promise<void>((resolve) => (g.reached = resolve))
  return { reached, release }
}

/** Stops the client from reading its socket: what it is sent piles up on the server. */
const stopReading = (c: { ws: WebSocket }) => (c.ws as unknown as { _socket: Socket })._socket.pause()
const startReading = (c: { ws: WebSocket }) => (c.ws as unknown as { _socket: Socket })._socket.resume()

beforeAll(async () => {
  handle = await createTestDb()
  hub = createHub(dbLoaders(() => handle.db))
  app = createTestApp(handle.db, { hub: () => hub })
  ;[owner, ava, ben, cy] = (await signUpCast(app, ['Owner Admin', 'Ava Author', 'Ben Reader', 'Cy Reader'])) as [Person, Person, Person, Person]
  http = await startServer(hub, gate)
  port = (http.address() as AddressInfo).port
})

afterAll(async () => {
  for (const extra of [http, ...extraServers]) {
    extra?.closeAllConnections()
    await new Promise<void>((resolve) => (extra ? extra.close(() => resolve()) : resolve()))
  }
  await handle.drop()
})

beforeEach(() => {
  msw.use(mswHttp.all(/^http:\/\/127\.0\.0\.1:\d+\//, () => passthrough()))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(async () => {
  vi.useRealTimers()
  for (const ws of clients.splice(0)) ws.terminate()
  hub.closeAll()
  await hub.idle()
  await handle.db.update(user).set({ banned: false })
  vi.restoreAllMocks()
})

// --- Helpers ---------------------------------------------------------------------------------------------------------------------

interface Client {
  ws: WebSocket
  /** Every JSON frame received, in order. */
  got: Record<string, unknown>[]
  /** The close code once closed. */
  code: number | undefined
  closed: Promise<number>
}

interface ConnectOptions {
  /** The Origin header: the app origin by default; `null` sends none; the string 'null' sends the literal `null`. */
  origin?: string | null
  autoPong?: boolean
  path?: string
  /** The server to connect to; the main one by default. */
  port?: number
}

type Opened = { status: 101; client: Client } | { status: number }

function connect(cookie: string | undefined, o: ConnectOptions = {}): Promise<Opened> {
  const headers: Record<string, string> = {}
  if (cookie) headers.cookie = cookie
  const origin = o.origin === undefined ? TEST_ORIGIN : o.origin
  if (origin !== null) headers.origin = origin
  const ws = new WebSocket(`ws://127.0.0.1:${o.port ?? port}${o.path ?? '/api/ws'}`, { headers, autoPong: o.autoPong ?? true })
  clients.push(ws)
  return new Promise((resolve) => {
    const client: Client = { ws, got: [], code: undefined, closed: undefined as never }
    client.closed = new Promise<number>((done) => {
      ws.on('close', (code) => {
        client.code = code
        done(code)
      })
    })
    ws.on('message', (data) => client.got.push(JSON.parse(String(data)) as Record<string, unknown>))
    ws.on('open', () => resolve({ status: 101, client }))
    ws.on('unexpected-response', (_req, res) => {
      res.resume()
      resolve({ status: res.statusCode ?? 0 })
    })
    // The server cut the connection before any answer (a path that is not the socket).
    ws.on('error', () => resolve({ status: 0 }))
  })
}

async function open(cookie: string | undefined, o: ConnectOptions = {}): Promise<Client> {
  const result = await connect(cookie, o)
  if (result.status !== 101) throw new Error(`expected an open socket, got ${result.status}`)
  return (result as { client: Client }).client
}

async function until(check: () => boolean, ms = 4000): Promise<void> {
  // performance.now, not Date.now: the liveness tests fake Date.
  const end = performance.now() + ms
  while (!check()) {
    if (performance.now() > end) throw new Error('timed out waiting')
    await realDelay(10)
  }
}

const frames = (c: Client, t: string) => c.got.filter((f) => f.t === t)

async function group(...people: Person[]): Promise<string> {
  const id = newId()
  const at = new Date(Date.now() - 86_400_000)
  await handle.db.insert(conversations).values({ id, kind: 'group', name: 'Project X', createdBy: people[0]!.id, createdAt: at })
  await handle.db.insert(conversationMembers).values(
    people.map((p, i) => ({ id: newId(), conversationId: id, userId: p.id, role: i === 0 ? 'owner' : 'member', joinedAt: at })),
  )
  return id
}

const typing = (conversationId: string) => JSON.stringify({ t: 'typing', conversationId })

// --- Review focus 4: hostile upgrades ----------------------------------------------------------------------------------------------

describe('the upgrade', () => {
  it('opens for a signed-in person with the right Origin', async () => {
    const c = await open(ava.cookie)
    expect(c.ws.readyState).toBe(WebSocket.OPEN)
    await until(() => hub.size() === 1)
  })

  it('refuses a request with no cookie (401) and one with an unknown session (401)', async () => {
    expect(await connect(undefined)).toEqual({ status: 401 })
    expect(await connect('better-auth.session_token=forged.value')).toEqual({ status: 401 })
    expect(hub.size()).toBe(0)
  })

  it('refuses a missing, literal null, foreign or near-miss Origin (403), even with a good session', async () => {
    expect(await connect(ava.cookie, { origin: null })).toEqual({ status: 403 })
    expect(await connect(ava.cookie, { origin: 'null' })).toEqual({ status: 403 })
    // the browser sends the scheme and host in lower case, and the check is exact
    expect(await connect(ava.cookie, { origin: 'HTTP://LOCALHOST:5173' })).toEqual({ status: 403 })
    expect(await connect(ava.cookie, { origin: 'https://evil.test' })).toEqual({ status: 403 })
    expect(await connect(ava.cookie, { origin: 'http://localhost:5174' })).toEqual({ status: 403 })
    expect(await connect(ava.cookie, { origin: `${TEST_ORIGIN}.evil.test` })).toEqual({ status: 403 })
    expect(hub.size()).toBe(0)
  })

  it('checks the Origin before the session: a foreign Origin without a cookie is 403, not 401', async () => {
    expect(await connect(undefined, { origin: 'https://evil.test' })).toEqual({ status: 403 })
  })

  it('refuses a blocked account (403) and ends its sessions', async () => {
    await handle.db.update(user).set({ banned: true }).where(eq(user.id, ben.id))
    expect(await connect(ben.cookie)).toEqual({ status: 403 })
    expect(hub.size()).toBe(0)
    await handle.db.update(user).set({ banned: false }).where(eq(user.id, ben.id))
    // the block deleted the session: it does not come back with the unblock
    expect(await connect(ben.cookie)).toEqual({ status: 401 })
    ben = { ...ben, cookie: await signInAgain(app, ben) }
  })

  it('leaves every other path to its caller: false, and the socket is not touched', () => {
    const handler = createUpgradeHandler({ origin: () => TEST_ORIGIN, auth: () => app.auth, hub })
    const touched: string[] = []
    const socket = new Proxy({}, { get: (_t, name) => (touched.push(String(name)), () => {}) }) as never
    for (const url of ['/', '/api/data', '/api/ws/extra', '/api/wsx', '/@vite/client?token=1', '/api']) {
      expect(handler({ url, headers: { 'sec-websocket-protocol': 'vite-hmr' } } as never, socket, Buffer.alloc(0)), url).toBe(false)
    }
    expect(touched).toEqual([])
  })

  it('answers a path of the server that is not the socket by cutting the connection (production wiring)', async () => {
    const result = await connect(ava.cookie, { path: '/elsewhere' })
    expect(result.status).not.toBe(101)
  })

  it('takes the path with a query string', async () => {
    const c = await open(ava.cookie, { path: '/api/ws?x=1' })
    expect(c.ws.readyState).toBe(WebSocket.OPEN)
  })

  it('refuses the 11th socket of one person with 1008 and keeps the first ten', async () => {
    const tabs: Client[] = []
    for (let i = 0; i < REALTIME.maxSocketsPerUser; i++) tabs.push(await open(ava.cookie))
    await until(() => hub.size() === REALTIME.maxSocketsPerUser)
    const eleventh = await open(ava.cookie)
    expect(await eleventh.closed).toBe(WS_CLOSE.tooMany)
    expect(tabs.every((t) => t.ws.readyState === WebSocket.OPEN)).toBe(true)
    expect(hub.size()).toBe(REALTIME.maxSocketsPerUser)
  })

  it('closes the socket with 4001 when the session reaches its expiresAt', async () => {
    const cookie = await signInAgain(app, cy)
    const [row] = await handle.db.select().from(session).where(eq(session.userId, cy.id)).orderBy(desc(session.createdAt)).limit(1)
    await handle.db.update(session).set({ expiresAt: new Date(Date.now() + 1200) }).where(eq(session.id, row!.id))
    const c = await open(cookie)
    expect(await c.closed).toBe(WS_CLOSE.sessionEnded)
    await handle.db.delete(session).where(eq(session.id, row!.id))
  })

  it('forgets a socket when it closes, so the person goes offline', async () => {
    const c = await open(ava.cookie)
    await until(() => hub.size() === 1)
    c.ws.close()
    await c.closed
    await until(() => hub.size() === 0)
  })
})

// --- A close while the upgrade is being checked ---------------------------------------------------------------------------------------

describe('a close during the upgrade', () => {
  it('sign-out between the session check and the registration closes the new socket with 4001', async () => {
    const cookie = await signInAgain(app, cy)
    const { reached, release } = holdCheck(gate)
    const pending = connect(cookie)
    await reached
    expect((await app.authFetch('/api/auth/sign-out', { cookie, body: {} })).status).toBe(200)
    release()
    const result = await pending
    if (result.status !== 101) throw new Error(`expected the socket to open first, got ${result.status}`)
    expect(await (result as { client: Client }).client.closed).toBe(WS_CLOSE.sessionEnded)
    expect(hub.size()).toBe(0)
  })

  it('an admin block in the same gap closes it with 4003', async () => {
    const cookie = await signInAgain(app, ben)
    const { reached, release } = holdCheck(gate)
    const pending = connect(cookie)
    await reached
    expect((await app.dataFetch(`/api/data/admin/accounts/${ben.id}/block`, { method: 'POST', cookie: owner.cookie })).status).toBe(204)
    release()
    const result = await pending
    if (result.status !== 101) throw new Error(`expected the socket to open first, got ${result.status}`)
    expect(await (result as { client: Client }).client.closed).toBe(WS_CLOSE.blocked)
    expect(hub.size()).toBe(0)
    await app.dataFetch(`/api/data/admin/accounts/${ben.id}/unblock`, { method: 'POST', cookie: owner.cookie })
    ben = { ...ben, cookie: await signInAgain(app, ben) }
  })

  it('a close of ANOTHER session in the gap does not touch the new socket', async () => {
    const mine = await signInAgain(app, ava)
    const other = await signInAgain(app, ava)
    const { reached, release } = holdCheck(gate)
    const pending = connect(mine)
    await reached
    expect((await app.authFetch('/api/auth/sign-out', { cookie: other, body: {} })).status).toBe(200)
    release()
    const result = await pending
    expect(result.status).toBe(101)
    await realDelay(150)
    expect((result as { client: Client }).client.ws.readyState).toBe(WebSocket.OPEN)
  })
})

describe('an output buffer that does not drain', () => {
  const big = (n: number) => ({ t: 'post.counts', postId: 'x'.repeat(n), likeCount: 0, commentCount: 0 }) as never

  it('cuts a client that never reads, before each send, once its backlog passes the cap', async () => {
    const c = await open(ava.cookie)
    await until(() => hub.size() === 1)
    stopReading(c)
    for (let i = 0; i < 60 && hub.size() > 0; i++) {
      hub.publish(big(1_000_000))
      await hub.idle()
      await realDelay(20)
    }
    expect(hub.size()).toBe(0)
    startReading(c)
    await c.closed
  })

  it('cuts it from the ping timer, before any further send, when a send took the backlog over the cap', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    const c = await open(ava.cookie)
    await until(() => hub.size() === 1)
    stopReading(c)
    let rounds = 0
    // The kernel takes the first megabytes, so the backlog is not visible at first. Each round: the client shows it is alive (so the
    // 60 s drop timer is not what ends this), one event goes out, then one ping interval passes. A send never ends the socket
    // here (the cap is checked BEFORE a send, and the previous round's ping timer already saw the crossing); the timer does.
    while (hub.size() > 0 && rounds++ < 80) {
      c.ws.send('{"t":"ping"}')
      await realDelay(30) // its pong goes out before the event does
      hub.publish(big(2_000_000))
      await hub.idle()
      await realDelay(30)
      expect(hub.size()).toBe(1)
      await vi.advanceTimersByTimeAsync(REALTIME.pingMs)
    }
    expect(hub.size()).toBe(0)
    expect(rounds).toBeLessThan(80)
    vi.useRealTimers()
    startReading(c)
    await c.closed
    expect(MAX_BUFFERED_BYTES).toBe(512 * 1024)
  })

  it('counts a client protocol ping in the frame limit, so ping control frames cannot flood the output', async () => {
    const c = await open(ava.cookie)
    await until(() => hub.size() === 1)
    for (let i = 0; i < 80; i++) c.ws.ping()
    expect(await c.closed).toBe(WS_CLOSE.tooMany)
  })

  it('answers a few client protocol pings with a pong', async () => {
    const c = await open(ava.cookie)
    let pongs = 0
    c.ws.on('pong', () => pongs++)
    for (let i = 0; i < 3; i++) c.ws.ping()
    await until(() => pongs === 3)
  })
})

// --- Frames --------------------------------------------------------------------------------------------------------------------------

describe('frames from the client', () => {
  it('answers a JSON ping with a pong on that socket only', async () => {
    const a = await open(ava.cookie)
    const b = await open(ben.cookie)
    a.ws.send(JSON.stringify({ t: 'ping' }))
    await until(() => frames(a, 'pong').length === 1)
    await realDelay(100)
    expect(frames(b, 'pong')).toEqual([])
  })

  it('ignores malformed JSON, unknown frames and extra fields, and keeps the socket', async () => {
    const a = await open(ava.cookie)
    for (const junk of ['not json', '{', '[]', 'null', '42', '{"t":"nope"}', '{"t":"ping","extra":1}', '{"t":"typing"}', '{"t":"typing","conversationId":7}', '{"t":"pong"}']) a.ws.send(junk)
    a.ws.send(JSON.stringify({ t: 'ping' }))
    await until(() => frames(a, 'pong').length === 1)
    expect(a.ws.readyState).toBe(WebSocket.OPEN)
    expect(a.got).toEqual([{ t: 'pong' }])
  })

  it('closes a 2 KB frame with 1009', async () => {
    const a = await open(ava.cookie)
    a.ws.send('x'.repeat(2048))
    expect(await a.closed).toBe(1009)
    await until(() => hub.size() === 0)
  })

  it('takes a frame of exactly 1 KB and closes at one byte more', async () => {
    const a = await open(ava.cookie)
    const pad = (n: number) => JSON.stringify({ t: 'ping', pad: 'x'.repeat(n) }) // strict schema: ignored, but read
    a.ws.send(pad(1024 - pad(0).length))
    a.ws.send(JSON.stringify({ t: 'ping' }))
    await until(() => frames(a, 'pong').length === 1)
    a.ws.send(pad(1024 - pad(0).length + 1))
    expect(await a.closed).toBe(1009)
  })

  it('closes a binary frame with 1003', async () => {
    const a = await open(ava.cookie)
    a.ws.send(Buffer.from([1, 2, 3]))
    expect(await a.closed).toBe(1003)
    await until(() => hub.size() === 0)
  })

  it('closes a socket that floods frames with 1008', async () => {
    const a = await open(ava.cookie)
    for (let i = 0; i < 80; i++) a.ws.send('{"t":"ping"}')
    expect(await a.closed).toBe(WS_CLOSE.tooMany)
  })
})

describe('typing', () => {
  it('reaches the other members and not the typist, a stranger or a former member', async () => {
    const id = await group(ava, ben)
    const old = newId()
    await handle.db.insert(conversationMembers).values({ id: old, conversationId: id, userId: cy.id, role: 'member', joinedAt: new Date(Date.now() - 80_000_000), leftAt: new Date(Date.now() - 40_000_000) })
    const a1 = await open(ava.cookie)
    const a2 = await open(ava.cookie)
    const b = await open(ben.cookie)
    const c = await open(cy.cookie)
    await until(() => hub.size() === 4)
    await hub.idle()
    a1.ws.send(typing(id))
    await until(() => frames(b, 'typing').length === 1)
    await realDelay(150)
    expect(frames(b, 'typing')).toEqual([{ t: 'typing', conversationId: id, userId: ava.id }])
    expect(frames(a1, 'typing')).toEqual([])
    expect(frames(a2, 'typing')).toEqual([])
    expect(frames(c, 'typing')).toEqual([])
  })

  it('is dropped for a person who is not a member, and for a conversation that does not exist', async () => {
    const id = await group(ava, ben)
    const b = await open(ben.cookie)
    const a = await open(ava.cookie)
    const c = await open(cy.cookie)
    await until(() => hub.size() === 3)
    await hub.idle()
    c.ws.send(typing(id))
    c.ws.send(typing('no-such-conversation'))
    c.ws.send(typing(''))
    await realDelay(300)
    expect(frames(b, 'typing')).toEqual([])
    expect(frames(a, 'typing')).toEqual([])
    expect(c.ws.readyState).toBe(WebSocket.OPEN)
    // the same socket can still do what it may: ping
    c.ws.send('{"t":"ping"}')
    await until(() => frames(c, 'pong').length === 1)
  })

  it('lets one typing frame through per two seconds for a person and a conversation', async () => {
    const id = await group(ava, ben)
    const a = await open(ava.cookie)
    const b = await open(ben.cookie)
    await until(() => hub.size() === 2)
    for (let i = 0; i < 3; i++) a.ws.send(typing(id))
    await until(() => frames(b, 'typing').length === 1)
    await realDelay(300)
    expect(frames(b, 'typing')).toHaveLength(1)
  })

  it('limits the typing frames of one socket, so made-up conversation ids cannot make the hub read the database at will', async () => {
    const a = await open(ava.cookie)
    const loads = vi.spyOn(handle.db, 'select')
    for (let i = 0; i < 30; i++) a.ws.send(typing(`made-up-${i}`))
    a.ws.send('{"t":"ping"}')
    await until(() => frames(a, 'pong').length === 1)
    await realDelay(300)
    // at most TYPING_PER_WINDOW membership reads (one select each) for 30 frames; the socket stays open
    expect(loads.mock.calls.length).toBeLessThanOrEqual(4 + 6)
    expect(a.ws.readyState).toBe(WebSocket.OPEN)
  })
})

describe('TypingThrottle', () => {
  it('allows one frame per window for a key, others at once, and forgets expired keys', () => {
    const t = new TypingThrottle()
    expect(t.allow('u', 'c', 1000)).toBe(true)
    expect(t.allow('u', 'c', 1999)).toBe(false)
    expect(t.allow('u', 'd', 1999)).toBe(true)
    expect(t.allow('v', 'c', 1999)).toBe(true)
    expect(t.allow('u', 'c', 3000)).toBe(true)
    expect(t.size).toBe(3)
    expect(t.allow('x', 'y', 6000)).toBe(true)
    expect(t.size).toBe(1)
  })

  it('stays bounded under a flood of distinct keys and recovers when they expire', () => {
    const t = new TypingThrottle()
    let allowed = 0
    for (let i = 0; i < 12_000; i++) if (t.allow('u', `c${i}`, 5000)) allowed++
    expect(allowed).toBe(10_000)
    expect(t.size).toBe(10_000)
    expect(t.allow('u', 'late', 7000)).toBe(true)
    expect(t.size).toBe(1)
  })
})

// --- Close hooks -------------------------------------------------------------------------------------------------------------------------

describe('close hooks', () => {
  it('sign-out closes that session with 4001 and leaves the same person other session open', async () => {
    const other = await signInAgain(app, ava)
    const here = await open(ava.cookie)
    const there = await open(other)
    const bens = await open(ben.cookie)
    await until(() => hub.size() === 3)
    const res = await app.authFetch('/api/auth/sign-out', { cookie: ava.cookie, body: {} })
    expect(res.status).toBe(200)
    expect(await here.closed).toBe(WS_CLOSE.sessionEnded)
    await realDelay(150)
    expect(there.ws.readyState).toBe(WebSocket.OPEN)
    expect(bens.ws.readyState).toBe(WebSocket.OPEN)
    ava = { ...ava, cookie: other }
  })

  it('a password change closes every connection of that person with 4001, and nobody else', async () => {
    const second = await signInAgain(app, cy)
    const one = await open(cy.cookie)
    const two = await open(second)
    const bens = await open(ben.cookie)
    await until(() => hub.size() === 3)
    const wrong = await app.authFetch('/api/auth/change-password', { cookie: cy.cookie, body: { currentPassword: 'not-it-at-all', newPassword: 'another-long-pass' } })
    expect(wrong.status).toBe(400)
    await realDelay(150)
    expect([one.ws.readyState, two.ws.readyState]).toEqual([WebSocket.OPEN, WebSocket.OPEN])
    const res = await app.authFetch('/api/auth/change-password', { cookie: cy.cookie, body: { currentPassword: 'longenough', newPassword: 'another-long-pass' } })
    expect(res.status).toBe(200)
    expect([await one.closed, await two.closed]).toEqual([WS_CLOSE.sessionEnded, WS_CLOSE.sessionEnded])
    expect(bens.ws.readyState).toBe(WebSocket.OPEN)
  })

  it('an admin block closes every connection of that person with 4003', async () => {
    const second = await signInAgain(app, ben)
    const one = await open(ben.cookie)
    const two = await open(second)
    const avas = await open(ava.cookie)
    await until(() => hub.size() === 3)
    const res = await app.dataFetch(`/api/data/admin/accounts/${ben.id}/block`, { method: 'POST', cookie: owner.cookie })
    expect(res.status).toBe(204)
    expect([await one.closed, await two.closed]).toEqual([WS_CLOSE.blocked, WS_CLOSE.blocked])
    expect(avas.ws.readyState).toBe(WebSocket.OPEN)
    expect(await connect(ben.cookie)).toEqual({ status: 401 })
    await app.dataFetch(`/api/data/admin/accounts/${ben.id}/unblock`, { method: 'POST', cookie: owner.cookie })
    ben = { ...ben, cookie: await signInAgain(app, ben) }
  })

  it('an admin password reset closes the person connections with 4001', async () => {
    const mine = await open(ava.cookie)
    const bens = await open(ben.cookie)
    await until(() => hub.size() === 2)
    const res = await app.dataFetch(`/api/data/admin/accounts/${ava.id}/password`, { cookie: owner.cookie, body: { newPassword: 'brand-new-pass' } })
    expect(res.status).toBe(204)
    expect(await mine.closed).toBe(WS_CLOSE.sessionEnded)
    expect(bens.ws.readyState).toBe(WebSocket.OPEN)
    ava = { ...ava, cookie: cookieOf(await app.signIn(ava.email, 'brand-new-pass', { ip: '10.0.1.2' })) }
  })
})

// --- Liveness and shutdown ---------------------------------------------------------------------------------------------------------------

describe('liveness', () => {
  const FAKED = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] as const

  /** Moves the fake clock in steps, giving the real network a turn after each step. */
  async function advance(ms: number, step: number = REALTIME.pingMs): Promise<void> {
    for (let left = ms; left > 0; left -= step) {
      await vi.advanceTimersByTimeAsync(Math.min(step, left))
      await realDelay(40)
    }
  }

  it('terminates a socket with no pong and no frame after 60 s, and its friends see it offline', async () => {
    vi.useFakeTimers({ toFake: [...FAKED] })
    await befriend(handle.db, ava.id, ben.id)
    hub.invalidateUser(ava.id)
    hub.invalidateUser(ben.id)
    const watcher = await open(ava.cookie)
    const silent = await open(ben.cookie, { autoPong: false })
    await until(() => frames(watcher, 'presence').some((f) => f.userId === ben.id && f.online === true))
    expect(hub.isOnline(ben.id)).toBe(true)

    await advance(REALTIME.dropMs - 1_000)
    expect(silent.ws.readyState).toBe(WebSocket.OPEN)
    await advance(1_000, 1_000)
    await until(() => silent.ws.readyState === WebSocket.CLOSED)
    await until(() => frames(watcher, 'presence').some((f) => f.userId === ben.id && f.online === false))
    expect(hub.isOnline(ben.id)).toBe(false)
    expect(watcher.ws.readyState).toBe(WebSocket.OPEN)
  })

  it('keeps a socket that only answers the protocol ping, past ten minutes, and keeps it online', async () => {
    vi.useFakeTimers({ toFake: [...FAKED] })
    const quiet = await open(ava.cookie)
    await advance(10 * 60_000 + 5_000)
    expect(quiet.ws.readyState).toBe(WebSocket.OPEN)
    expect(hub.isOnline(ava.id)).toBe(true)
  })

  it('keeps a socket that sends frames but never answers a ping', async () => {
    vi.useFakeTimers({ toFake: [...FAKED] })
    const talker = await open(ava.cookie, { autoPong: false })
    for (let i = 0; i < 6; i++) {
      await advance(30_000, 30_000)
      talker.ws.send('{"t":"ping"}')
      await realDelay(40)
    }
    expect(talker.ws.readyState).toBe(WebSocket.OPEN)
  })
})

describe('shutdown', () => {
  it('closes every socket with 1001 and forgets them', async () => {
    const own = createHub(dbLoaders(() => handle.db))
    const server = await startServer(own)
    extraServers.push(server)
    const a = await open(ava.cookie, { port: portOf(server) })
    const b = await open(ben.cookie, { port: portOf(server) })
    await until(() => own.size() === 2)
    closeRealtime(50, own)
    expect([await a.closed, await b.closed]).toEqual([WS_CLOSE.goingAway, WS_CLOSE.goingAway])
    await until(() => own.size() === 0)
  })

  it('refuses an upgrade that starts, and one that is still checking its session, with 503', async () => {
    const own = createHub(dbLoaders(() => handle.db))
    const g: Gate = { hold: undefined, reached: undefined }
    const server = await startServer(own, g)
    extraServers.push(server)
    const { reached, release } = holdCheck(g)
    const pending = connect(ava.cookie, { port: portOf(server) })
    await reached
    closeRealtime(50, own)
    release()
    expect(await pending).toEqual({ status: 503 })
    expect(await connect(ava.cookie, { port: portOf(server) })).toEqual({ status: 503 })
    expect(own.size()).toBe(0)
  })

  it('cuts only the sockets of the hub it closes: the timer of one shutdown never touches another hub', async () => {
    // Was the cause of a flaky test: the socket server is one per process, and the grace timer of an earlier test cut the client of a later one.
    const stays = createHub(dbLoaders(() => handle.db))
    const goes = createHub(dbLoaders(() => handle.db))
    const stayServer = await startServer(stays)
    const goServer = await startServer(goes)
    extraServers.push(stayServer, goServer)
    const keeper = await open(ava.cookie, { port: portOf(stayServer) })
    const leaver = await open(ben.cookie, { port: portOf(goServer) })
    await until(() => stays.size() === 1 && goes.size() === 1)
    stopReading(leaver) // it ignores the close frame, so only the grace timer ends it
    closeRealtime(20, goes)
    await realDelay(150)
    expect(keeper.ws.readyState).toBe(WebSocket.OPEN)
    expect(stays.size()).toBe(1)
    startReading(leaver)
    await leaver.closed
  })

  it('cuts, after 2 s, a client that ignores the close frame', async () => {
    const own = createHub(dbLoaders(() => handle.db))
    const server = await startServer(own)
    extraServers.push(server)
    const seen: Socket[] = []
    server.on('connection', (socket) => seen.push(socket))
    const c = await open(ava.cookie, { port: portOf(server) })
    await until(() => own.size() === 1)
    // the server end of this client's connection: this server has no other
    expect(seen).toHaveLength(1)
    const mine = seen[0]!
    stopReading(c)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    closeRealtime(undefined, own)
    await vi.advanceTimersByTimeAsync(1_999)
    expect(mine.destroyed).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(mine.destroyed).toBe(true)
    vi.useRealTimers()
  })
})
