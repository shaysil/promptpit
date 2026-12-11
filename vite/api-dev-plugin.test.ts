import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import { http as mswHttp, passthrough } from 'msw'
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
