import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import { http as mswHttp, passthrough } from 'msw'
import { WebSocket } from 'ws'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { server as msw } from '../api/_test/setup.ts'
import { apiDevPlugin, hostAllowed, loadServerEnv, resolveApiFile } from './api-dev-plugin.ts'

const ENV_KEYS = ['PP_TEST_FROM_FILE', 'PP_TEST_ALREADY_SET', 'VERCEL', 'RENDER'] as const

let root: string
let vite: ViteDevServer
let httpServer: Server
let base: string
const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {}

function write(rel: string, content: string) {
  const file = path.join(root, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

beforeAll(async () => {
  for (const key of ENV_KEYS) saved[key] = process.env[key]
  process.env.PP_TEST_ALREADY_SET = 'from-process'
  delete process.env.VERCEL
  delete process.env.RENDER

  root = mkdtempSync(path.join(tmpdir(), 'pp-api-dev-'))
  write('.env', 'PP_TEST_FROM_FILE=from-file\nPP_TEST_ALREADY_SET=from-file\nVERCEL=1\nRENDER=true\n')
  write(
    'api/echo.ts',
    `export async function POST(request: Request) {
       const body = await request.json()
       const headers = new Headers({ 'x-seen-method': request.method, 'x-seen-url': new URL(request.url).pathname + new URL(request.url).search })
       headers.append('Set-Cookie', 'a=1; Path=/')
       headers.append('Set-Cookie', 'b=2; Path=/')
       return new Response(JSON.stringify({ got: body, origin: request.headers.get('origin') }), { status: 201, headers })
     }
     export function GET() {
       return new Response(JSON.stringify({ file: process.env.PP_TEST_FROM_FILE, set: process.env.PP_TEST_ALREADY_SET, vercel: process.env.VERCEL ?? null, render: process.env.RENDER ?? null }))
     }`,
  )
  write(
    'api/data/index.ts',
    `export const GET = (request: Request) => new Response(JSON.stringify({ url: request.url.replace(/^https?:\\/\\/[^/]+/, '') }))`,
  )
  write('api/boom.ts', `export function GET() { throw new Error('select * from secret') }`)
  write('api/_lib/http.ts', `export const GET = () => new Response('leaked')`)
  write('api/_test/setup.ts', `export const GET = () => new Response('leaked')`)
  write('api/test/setup.ts', `export const GET = () => new Response('leaked')`)
  write('api/echo.test.ts', `export const GET = () => new Response('leaked')`)

  vite = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    // The default watcher stays on: the hot-edit test below relies on Vite invalidating a changed handler.
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [apiDevPlugin()],
  })
  httpServer = createHttpServer(vite.middlewares)
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`
})

// The shared msw server errors on unhandled requests; these go to the real local test server.
beforeEach(() => {
  msw.use(mswHttp.all(/^http:\/\/127\.0\.0\.1:\d+\//, () => passthrough()))
})

afterAll(async () => {
  httpServer?.close()
  await vite?.close()
  rmSync(root, { recursive: true, force: true })
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

describe('apiDevPlugin', () => {
  it('passes a POST JSON body in, and status, headers, cookies and body out', async () => {
    const res = await fetch(`${base}/api/echo?x=1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ hello: 'שלום' }),
    })
    expect(res.status).toBe(201)
    expect(res.headers.get('x-seen-method')).toBe('POST')
    expect(res.headers.get('x-seen-url')).toBe('/api/echo?x=1')
    expect(res.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/'])
    expect(await res.json()).toEqual({ got: { hello: 'שלום' }, origin: base })
  })

  it('serves api/data/index.ts for /api/data/a/b with the original URL', async () => {
    const res = await fetch(`${base}/api/data/a/b?q=1`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: '/api/data/a/b?q=1' })
    expect((await fetch(`${base}/api/data`)).status).toBe(200)
  })

  it('answers 405 with Allow when the method is not exported', async () => {
    const res = await fetch(`${base}/api/echo`, { method: 'DELETE' })
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET, HEAD, POST')
    expect(((await res.json()) as { error: { code: string; reason?: string } }).error.code).toBeTruthy()
  })

  it('answers HEAD from the GET export without a body', async () => {
    const res = await fetch(`${base}/api/echo`, { method: 'HEAD' })
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('')
  })

  it('answers a JSON 404 for an unknown path and never serves helpers, test support or test files', async () => {
    for (const url of ['/api/nope', '/api/data/../_lib/http', '/api/_lib/http', '/api/_lib/http.ts', '/api/_test/setup', '/api/test/setup', '/api/echo.test', '/api/%5Flib/http']) {
      const res = await fetch(`${base}${url}`)
      expect(res.status, url).toBe(404)
      expect(res.headers.get('content-type')).toContain('application/json')
      expect(await res.text()).not.toContain('leaked')
    }
  })

  it('does not treat a deeper path under a helper directory as a function', async () => {
    expect((await fetch(`${base}/api/_lib/anything/else`)).status).toBe(404)
  })

  it('answers 500 JSON for a throwing handler without leaking its message', async () => {
    const res = await fetch(`${base}/api/boom`)
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('select')
  })

  it('puts a variable from the env file in process.env, without overriding one already set', async () => {
    const body = (await (await fetch(`${base}/api/echo`)).json()) as { file: string; set: string }
    expect(body.file).toBe('from-file')
    expect(body.set).toBe('from-process')
  })

  it('never copies VERCEL or RENDER from an env file', async () => {
    expect(process.env.VERCEL).toBeUndefined()
    expect(process.env.RENDER).toBeUndefined()
    const body = (await (await fetch(`${base}/api/echo`)).json()) as { vercel: string | null; render: string | null }
    expect(body.vercel).toBeNull()
    expect(body.render).toBeNull()
  })

  it('leaves non-API URLs to the next middleware', async () => {
    const res = await fetch(`${base}/not-api`)
    expect(res.status).toBe(404)
    expect(res.headers.get('content-type') ?? '').not.toContain('application/json')
  })
})

/** A request with an arbitrary Host header (fetch forbids setting it). */
function rawGet(host: string, urlPath: string, method = 'GET'): Promise<{ status: number; body: string }> {
  const { port } = httpServer.address() as AddressInfo
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: urlPath, method, headers: { host } }, (res) => {
      let body = ''
      res.on('data', (chunk) => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

describe('host check (DNS rebinding)', () => {
  it('serves a normal localhost request', async () => {
    const { port } = httpServer.address() as AddressInfo
    expect((await rawGet(`localhost:${port}`, '/api/echo')).status).toBe(200)
    expect((await rawGet(`127.0.0.1:${port}`, '/api/echo')).status).toBe(200)
    expect((await rawGet(`[::1]:${port}`, '/api/echo')).status).toBe(200)
  })

  it('refuses a rebinding Host with a 403 before any handler runs', async () => {
    for (const host of ['evil.com:5173', 'localhost.evil.com', 'evil.com']) {
      const res = await rawGet(host, '/api/echo')
      expect(res.status, host).toBe(403)
      // Vite's own host check may answer first (plain text); either way the handler must not have run.
      expect(res.body).not.toContain('"file"')
    }
  })

  it('applies to unknown paths too', async () => {
    expect((await rawGet('evil.com:5173', '/api/nope')).status).toBe(403)
  })

  it('hostAllowed follows allowedHosts', () => {
    expect(hostAllowed('dev.example.test:5173', undefined)).toBe(false)
    expect(hostAllowed('dev.example.test:5173', ['dev.example.test'])).toBe(true)
    expect(hostAllowed('a.example.test', ['.example.test'])).toBe(true)
    expect(hostAllowed('example.test', ['.example.test'])).toBe(true)
    expect(hostAllowed('badexample.test', ['.example.test'])).toBe(false)
    expect(hostAllowed('anything.test', true)).toBe(true)
    expect(hostAllowed('192.168.1.20:5173', undefined)).toBe(true)
    expect(hostAllowed(undefined, true)).toBe(false)
  })
})

describe('HEAD through the bridge', () => {
  it('runs the GET export of a handler and sends no body', async () => {
    const res = await fetch(`${base}/api/data/a/b`, { method: 'HEAD' })
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('')
  })
})

describe('editing a handler', () => {
  it('takes effect without restarting the server', async () => {
    write('api/hot.ts', "export const GET = () => new Response('v1')")
    expect(await (await fetch(`${base}/api/hot`)).text()).toBe('v1')
    write('api/hot.ts', "export const GET = () => new Response('v2')")
    let seen = ''
    for (let i = 0; i < 50 && seen !== 'v2'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      seen = await (await fetch(`${base}/api/hot`)).text()
    }
    expect(seen).toBe('v2')
  })
})

describe('loadServerEnv', () => {
  it('skips RENDER even when the file sets it, and keeps a real RENDER', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pp-env-'))
    writeFileSync(path.join(dir, '.env'), 'RENDER=true\nPP_X=1\n')
    const target: NodeJS.ProcessEnv = {}
    loadServerEnv('development', dir, target)
    expect(target.RENDER).toBeUndefined()
    expect(target.PP_X).toBe('1')
    const onRender: NodeJS.ProcessEnv = { RENDER: 'true' }
    loadServerEnv('development', dir, onRender)
    expect(onRender.RENDER).toBe('true')
    rmSync(dir, { recursive: true, force: true })
  })

  it('skips VERCEL even when the file sets it, and keeps a real VERCEL', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pp-env-'))
    writeFileSync(path.join(dir, '.env'), 'VERCEL=1\nPP_X=1\n')
    const target: NodeJS.ProcessEnv = {}
    loadServerEnv('development', dir, target)
    expect(target.VERCEL).toBeUndefined()
    expect(target.PP_X).toBe('1')
    const onVercel: NodeJS.ProcessEnv = { VERCEL: '1' }
    loadServerEnv('development', dir, onVercel)
    expect(onVercel.VERCEL).toBe('1')
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('resolveApiFile', () => {
  it('prefers the file over the directory index and rejects unsafe segments', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pp-resolve-'))
    mkdirSync(path.join(dir, 'a'), { recursive: true })
    writeFileSync(path.join(dir, 'a.ts'), '')
    writeFileSync(path.join(dir, 'a', 'index.ts'), '')
    expect(resolveApiFile(dir, ['a'])).toBe(path.join(dir, 'a.ts'))
    expect(resolveApiFile(dir, ['a', 'x', 'y'])).toBe(path.join(dir, 'a', 'index.ts'))
    expect(resolveApiFile(dir, ['..', 'a'])).toBeUndefined()
    expect(resolveApiFile(dir, [])).toBeUndefined()
    rmSync(dir, { recursive: true, force: true })
  })
})

// The live link (RC.9): a connection upgrade for /api/ws goes to server/realtime.ts (here a stand-in that records what it was
// given); Vite's own HMR socket and every other upgrade are left alone. Needs a Vite server with its own http server.
describe('upgrade for /api/ws', () => {
  let liveRoot: string
  let live: ViteDevServer
  let livePort: number

  const seen = () => (globalThis as { __ppUpgrade?: { url: string; origin: string; calls: number } }).__ppUpgrade

  beforeAll(async () => {
    liveRoot = mkdtempSync(path.join(tmpdir(), 'pp-api-ws-'))
    const put = (rel: string, content: string) => {
      mkdirSync(path.dirname(path.join(liveRoot, rel)), { recursive: true })
      writeFileSync(path.join(liveRoot, rel), content)
    }
    put('api/ping.ts', "export const GET = () => new Response('pong')")
    put(
      'server/realtime.ts',
      `export function realtimeFromEnv(origin) {
         return (req, socket) => {
           const g = globalThis
           g.__ppUpgrade = { url: req.url, origin: origin(), calls: (g.__ppUpgrade?.calls ?? 0) + 1 }
           socket.end('HTTP/1.1 401 Unauthorized\\r\\nContent-Length: 0\\r\\n\\r\\n')
           return true
         }
       }`,
    )
    live = await createServer({
      root: liveRoot,
      configFile: false,
      logLevel: 'silent',
      appType: 'custom',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [apiDevPlugin()],
    })
    await live.listen()
    livePort = (live.httpServer!.address() as AddressInfo).port
  })

  beforeEach(() => {
    delete (globalThis as { __ppUpgrade?: unknown }).__ppUpgrade
    msw.use(mswHttp.all(/^http:\/\/127\.0\.0\.1:\d+\//, () => passthrough()))
  })

  afterAll(async () => {
    await live?.close()
    rmSync(liveRoot, { recursive: true, force: true })
  })

  /** Opens a socket and resolves with how the server answered: `101` or the status of a refusal. */
  function attempt(urlPath: string, options: { protocol?: string; headers?: Record<string, string> } = {}): Promise<number> {
    return new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${livePort}${urlPath}`, options.protocol ? [options.protocol] : [], { headers: options.headers })
      ws.on('open', () => {
        ws.close()
        resolve(101)
      })
      ws.on('unexpected-response', (_req, res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      ws.on('error', () => resolve(0))
    })
  }

  it('hands /api/ws to server/realtime.ts with the Origin http://<Host>, and sends back what it answers', async () => {
    expect(await attempt('/api/ws?x=1')).toBe(401)
    expect(seen()).toEqual({ url: '/api/ws?x=1', origin: `http://127.0.0.1:${livePort}`, calls: 1 })
  })

  it('refuses a Host that is not allowed with 403 before loading anything', async () => {
    expect(await attempt('/api/ws', { headers: { host: 'evil.test:5173' } })).toBe(403)
    expect(seen()).toBeUndefined()
  })

  it('ignores an upgrade for / with sec-websocket-protocol: vite-hmr: Vite answers it, the bridge does not', async () => {
    expect(await attempt('/', { protocol: 'vite-hmr' })).toBe(101)
    expect(seen()).toBeUndefined()
  })

  it('ignores a look-alike path and keeps serving plain requests', async () => {
    // Nothing takes this upgrade (Vite wants its protocol), so no answer comes: the bridge must not have answered it either.
    const result = await Promise.race([attempt('/api/ws/extra'), new Promise<string>((resolve) => setTimeout(() => resolve('no answer'), 400))])
    expect(result).toBe('no answer')
    expect(seen()).toBeUndefined()
    expect(await (await fetch(`http://127.0.0.1:${livePort}/api/ping`)).text()).toBe('pong')
  })
})

// The real server/realtime.ts through the bridge (ssrLoadModule of the repository's own file, with `ws` and the api/ modules behind it).
// No Origin: the real handler answers 403 before it reads a session or the database.
describe('upgrade for /api/ws with the real server/realtime.ts', () => {
  let repoVite: ViteDevServer
  let repoPort: number
  let emptyEnv: string

  beforeAll(async () => {
    emptyEnv = mkdtempSync(path.join(tmpdir(), 'pp-api-ws-env-'))
    repoVite = await createServer({
      root: path.resolve(import.meta.dirname, '..'),
      configFile: false,
      envDir: emptyEnv, // no .env file of the repository is read
      logLevel: 'silent',
      appType: 'custom',
      server: { host: '127.0.0.1', port: 0, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [apiDevPlugin()],
    })
    await repoVite.listen()
    repoPort = (repoVite.httpServer!.address() as AddressInfo).port
    // The first load of the real handler imports `better-auth`, `drizzle-orm`, `zod` and `ws` natively. Measured here: 4 to 6 s cold,
    // 11 s under load, so it cannot sit inside the 5 s test. Cold in the test it timed out, and `afterAll` then closed the Vite server
    // under the load ("transport was disconnected", logged as `UPGRADE /api/ws failed (Error)`). Load it here, once, with a fitting limit.
    await repoVite.ssrLoadModule('/server/realtime.ts')
  }, 60_000)

  beforeEach(() => {
    msw.use(mswHttp.all(/^http:\/\/127\.0\.0\.1:\d+\//, () => passthrough()))
  })

  afterAll(async () => {
    await repoVite?.close()
    rmSync(emptyEnv, { recursive: true, force: true })
  })

  function status(headers: Record<string, string>): Promise<number> {
    return new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${repoPort}/api/ws`, { headers })
      ws.on('open', () => {
        ws.close()
        resolve(101)
      })
      ws.on('unexpected-response', (_req, res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      ws.on('error', () => resolve(0))
    })
  }

  it('answers 403 for a missing Origin and for a foreign one, and 401 for the right Origin with no cookie', async () => {
    expect(await status({})).toBe(403)
    expect(await status({ origin: 'https://evil.test' })).toBe(403)
    expect(await status({ origin: `http://127.0.0.1:${repoPort}` })).toBe(401)
  })
})
