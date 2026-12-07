import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import { http as mswHttp, passthrough } from 'msw'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { server as msw } from '../api/test/setup.ts'
import { apiDevPlugin, loadServerEnv, resolveApiFile } from './api-dev-plugin.ts'

const ENV_KEYS = ['PP_TEST_FROM_FILE', 'PP_TEST_ALREADY_SET', 'VERCEL'] as const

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

  root = mkdtempSync(path.join(tmpdir(), 'pp-api-dev-'))
  write('.env', 'PP_TEST_FROM_FILE=from-file\nPP_TEST_ALREADY_SET=from-file\nVERCEL=1\n')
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
       return new Response(JSON.stringify({ file: process.env.PP_TEST_FROM_FILE, set: process.env.PP_TEST_ALREADY_SET, vercel: process.env.VERCEL ?? null }))
     }`,
  )
  write(
    'api/data/index.ts',
    `export const GET = (request: Request) => new Response(JSON.stringify({ url: request.url.replace(/^https?:\\/\\/[^/]+/, '') }))`,
  )
  write('api/boom.ts', `export function GET() { throw new Error('select * from secret') }`)
  write('api/_lib/http.ts', `export const GET = () => new Response('leaked')`)
  write('api/test/setup.ts', `export const GET = () => new Response('leaked')`)
  write('api/echo.test.ts', `export const GET = () => new Response('leaked')`)

  vite = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, watch: null },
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
    for (const url of ['/api/nope', '/api/data/../_lib/http', '/api/_lib/http', '/api/_lib/http.ts', '/api/test/setup', '/api/echo.test', '/api/%5Flib/http']) {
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

  it('never copies VERCEL from an env file', async () => {
    expect(process.env.VERCEL).toBeUndefined()
    expect(((await (await fetch(`${base}/api/echo`)).json()) as { vercel: string | null }).vercel).toBeNull()
  })

  it('leaves non-API URLs to the next middleware', async () => {
    const res = await fetch(`${base}/not-api`)
    expect(res.status).toBe(404)
    expect(res.headers.get('content-type') ?? '').not.toContain('application/json')
  })
})

describe('loadServerEnv', () => {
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
