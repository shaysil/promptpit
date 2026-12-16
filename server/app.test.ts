// The production server (PLAN RD.3, design steps 1 and 8): routing, the static files and SPA fallback, path escapes,
// 404/405/500, HEAD, the origin from BETTER_AUTH_URL, the client IP and the security headers, and a client that aborts.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp, type Handlers, MAX_BODY_BYTES } from './app.ts'
import { MEDIA_UPLOAD_BODY_LIMIT } from '../shared/rules/media.ts'
import { securityHeaders } from './headers.ts'

const ORIGIN = 'https://pp.test'
const INDEX = '<!doctype html><title>PromptPit</title>'
const APP_JS = 'console.log("app")'

let root: string
let distDir: string
let server: Server | undefined
let port = 0

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'pp-server-'))
  distDir = path.join(root, 'dist')
  mkdirSync(path.join(distDir, 'assets'), { recursive: true })
  writeFileSync(path.join(distDir, 'index.html'), INDEX)
  writeFileSync(path.join(distDir, 'assets', 'app-abc.js'), APP_JS)
  writeFileSync(path.join(distDir, 'sw.js'), 'self.addEventListener("fetch", () => {})')
  writeFileSync(path.join(distDir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  // Outside dist/: a path escape would reach these.
  writeFileSync(path.join(root, 'package.json'), '{"secret":true}')
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

afterEach(async () => {
  vi.restoreAllMocks()
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()))
  server?.closeAllConnections()
  server = undefined
})

async function start(handlers: { data?: Handlers; auth?: Handlers; blobOrigin?: () => string | undefined; origin?: () => string } = {}) {
  const app = createApp({
    distDir,
    origin: handlers.origin ?? (() => ORIGIN),
    data: handlers.data ?? {},
    auth: handlers.auth ?? {},
    // Not from the process environment: a developer's `.env.local` must not change what these tests expect.
    blobOrigin: handlers.blobOrigin ?? (() => undefined),
  })
  server = createServer((req, res) => void app(req, res))
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
}

type Raw = { status: number; headers: Record<string, string | string[] | undefined>; body: string }

function send(pathname: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Raw> {
  return new Promise<Raw>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: pathname, method: init.method ?? 'GET', headers: init.headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString() }))
    })
    req.on('error', reject)
    req.end(init.body)
  })
}

const ok = (body: unknown = { data: 'ok' }) => async () => Response.json(body)

function expectSecurityHeaders(raw: Raw) {
  for (const [name, value] of Object.entries(securityHeaders({ connectSrc: ['wss://pp.test'] }))) expect(raw.headers[name.toLowerCase()]).toBe(value)
}

describe('static files and the SPA fallback', () => {
  it('serves index.html for / and for a deep link, as no-cache HTML', async () => {
    await start()
    for (const pathname of ['/', '/u/maya', '/p/01H0000000000000000000000?x=1', '/index.html']) {
      const raw = await send(pathname)
      expect(raw.status, pathname).toBe(200)
      expect(raw.body).toBe(INDEX)
      expect(raw.headers['content-type']).toBe('text/html; charset=utf-8')
      expect(raw.headers['cache-control']).toBe('no-cache')
    }
  })

  it('serves a hashed asset as immutable JavaScript', async () => {
    await start()
    const raw = await send('/assets/app-abc.js')
    expect(raw.status).toBe(200)
    expect(raw.body).toBe(APP_JS)
    expect(raw.headers['content-type']).toBe('text/javascript; charset=utf-8')
    expect(raw.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(raw.headers['content-length']).toBe(String(Buffer.byteLength(APP_JS)))
  })

  it('serves the service worker as no-cache and other root files for an hour', async () => {
    await start()
    const sw = await send('/sw.js')
    expect(sw.headers['cache-control']).toBe('no-cache')
    const icon = await send('/favicon.svg')
    expect(icon.headers['content-type']).toBe('image/svg+xml')
    expect(icon.headers['cache-control']).toBe('public, max-age=3600')
  })

  it('answers 404, not index.html, for a missing hashed asset', async () => {
    await start()
    const raw = await send('/assets/missing.js')
    expect(raw.status).toBe(404)
    expect(raw.body).not.toContain('<!doctype')
    expect(raw.headers['content-type']).toBe('text/plain; charset=utf-8')
  })

  it('never serves a file outside dist/ (encoded traversal, backslashes, NUL)', async () => {
    await start()
    for (const pathname of [
      '/%2e%2e/package.json',
      '/..%2fpackage.json',
      '/..%5cpackage.json',
      '/..%5c..%5cserver/index.ts',
      '/assets/%2e%2e/%2e%2e/package.json',
      '/a%00b',
      '/assets/%00',
      '/%E0%A4%A',
    ]) {
      const raw = await send(pathname)
      expect(raw.status, pathname).toBe(404)
      expect(raw.body, pathname).not.toContain('secret')
    }
  })

  it('sends headers only for HEAD', async () => {
    await start()
    const raw = await send('/assets/app-abc.js', { method: 'HEAD' })
    expect(raw.status).toBe(200)
    expect(raw.body).toBe('')
    expect(raw.headers['content-length']).toBe(String(Buffer.byteLength(APP_JS)))
  })

  it('answers 405 with Allow for a POST to a page', async () => {
    await start()
    const raw = await send('/u/maya', { method: 'POST', body: 'x' })
    expect(raw.status).toBe(405)
    expect(raw.headers.allow).toBe('GET, HEAD')
  })

  it('answers 400 for a request target that is not a path, and folds a leading // into /', async () => {
    const seen: string[] = []
    await start({ data: { GET: async (request) => (seen.push(request.url), Response.json({ data: 1 })) } })
    expect((await send('*', { method: 'OPTIONS' })).status).toBe(400)
    expect((await send('http://evil.test/api/data/posts')).status).toBe(400)
    const page = await send('//evil.test/api/data/posts')
    expect(page.status).toBe(200)
    expect(page.body).toBe(INDEX) // the page /evil.test/api/data/posts, not a call to evil.test
    expect((await send('//api/data/posts')).status).toBe(200)
    expect(seen).toEqual(['https://pp.test/api/data/posts']) // the configured origin, never a host from the path
  })
})

describe('API routing', () => {
  it('sends /api/data/* to data with the configured origin and the original URL, whatever Host says', async () => {
    const seen: Request[] = []
    await start({ data: { GET: async (request) => (seen.push(request), Response.json({ data: [] })) } })
    const raw = await send('/api/data/posts?x=1', { headers: { Host: 'evil.test' } })
    expect(raw.status).toBe(200)
    expect(seen[0]?.url).toBe('https://pp.test/api/data/posts?x=1')
    expect(new URL(seen[0]!.url).href).toBe('https://pp.test/api/data/posts?x=1')
  })

  it('sends /api/data and /api/auth (no trailing slash) and /api/auth/* to their entries', async () => {
    const hits: string[] = []
    await start({
      data: { GET: async (r) => (hits.push(`data ${new URL(r.url).pathname}`), Response.json({ data: 1 })) },
      auth: { GET: async (r) => (hits.push(`auth ${new URL(r.url).pathname}`), Response.json({ data: 1 })) },
    })
    await send('/api/data')
    await send('/api/auth')
    await send('/api/auth/get-session')
    expect(hits).toEqual(['data /api/data', 'auth /api/auth', 'auth /api/auth/get-session'])
  })

  it('answers a JSON 404 for any other /api path', async () => {
    const data = vi.fn(ok())
    await start({ data: { GET: data }, auth: { GET: data } })
    for (const pathname of ['/api', '/api/', '/api/nope', '/api/database/x', '/api/authx']) {
      const raw = await send(pathname)
      expect(raw.status, pathname).toBe(404)
      expect(JSON.parse(raw.body), pathname).toEqual({ error: { code: 'not_found', message: 'Not found' } })
    }
    expect(data).not.toHaveBeenCalled()
  })

  it('answers 405 with Allow for a method the entry does not export', async () => {
    await start({ auth: { GET: ok(), POST: ok() } })
    const raw = await send('/api/auth/sign-out', { method: 'DELETE' })
    expect(raw.status).toBe(405)
    expect(raw.headers.allow).toBe('GET, HEAD, POST')
    expect(JSON.parse(raw.body).error.code).toBe('not_found')
  })

  it('falls back from HEAD to GET and sends no body', async () => {
    const methods: string[] = []
    await start({ data: { GET: async (r) => (methods.push(r.method), Response.json({ data: { ok: true } })) } })
    const raw = await send('/api/data/health', { method: 'HEAD' })
    expect(raw.status).toBe(200)
    expect(raw.body).toBe('')
    expect(methods).toEqual(['HEAD'])
  })

  it('answers 500 server_error for a throwing handler and logs the error name only', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await start({
      data: {
        GET: async () => {
          throw new TypeError('select * from users where email = secret@x.test')
        },
      },
    })
    const raw = await send('/api/data/posts')
    expect(raw.status).toBe(500)
    expect(JSON.parse(raw.body)).toEqual({ error: { code: 'server_error', message: 'Something went wrong' } })
    const logged = spy.mock.calls.map((call) => call.map(String).join(' ')).join('\n')
    expect(logged).toContain('TypeError')
    expect(logged).not.toContain('secret')
    expect(logged).not.toContain('select')
  })

  it('answers 500 when the configured origin cannot be read', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const app = createApp({
      distDir,
      origin: () => {
        throw new RangeError('bad config value')
      },
      data: { GET: ok() },
      auth: {},
    })
    server = createServer((req, res) => void app(req, res))
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
    const raw = await send('/api/data/posts')
    expect(raw.status).toBe(500)
    expect(String(spy.mock.calls[0]?.[0])).not.toContain('bad config value')
  })
})

describe('security headers', () => {
  it('are on every response: static, fallback, 404, 405, API, 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await start({
      data: {
        GET: ok(),
        POST: async () => {
          throw new Error('boom')
        },
      },
    })
    const responses = [
      await send('/'),
      await send('/u/maya'),
      await send('/assets/app-abc.js'),
      await send('/assets/missing.js'),
      await send('/%2e%2e/package.json'),
      await send('/u/maya', { method: 'PUT' }),
      await send('/api/nope'),
      await send('/api/auth/x', { method: 'DELETE' }),
      await send('/api/data/posts'),
      await send('/api/data/posts', { method: 'POST', body: '{}' }),
    ]
    expect(responses.map((raw) => raw.status)).toEqual([200, 200, 200, 404, 404, 405, 404, 405, 200, 500])
    for (const raw of responses) expectSecurityHeaders(raw)
  })

  it('keep a handler from replacing them', async () => {
    await start({ data: { GET: async () => new Response('{}', { headers: { 'X-Frame-Options': 'ALLOWALL', 'Content-Security-Policy': "default-src *" } }) } })
    expectSecurityHeaders(await send('/api/data/x'))
  })

  it('put the bucket origin and the wss origin in connect-src of every response (IM.9, RC.9)', async () => {
    const bucket = 'https://promptpit-k7q2x.s3.eu-north-1.amazonaws.com'
    await start({ data: { GET: ok() }, blobOrigin: () => bucket })
    for (const pathname of ['/', '/api/data/x', '/api/nope']) {
      const raw = await send(pathname)
      expect(raw.headers['content-security-policy'], pathname).toBe(securityHeaders({ connectSrc: [bucket, 'wss://pp.test'] })['Content-Security-Policy'])
      expect(String(raw.headers['content-security-policy'])).toContain(`connect-src 'self' ${bucket} wss://pp.test;`)
    }
    await new Promise<void>((resolve) => server!.close(() => resolve()))
    await start({ data: { GET: ok() }, blobOrigin: () => undefined })
    expect(String((await send('/')).headers['content-security-policy'])).toContain("connect-src 'self' wss://pp.test;")
  })

  it('send Strict-Transport-Security only when the public origin is https, never on local http', async () => {
    const hsts = { hsts: true }
    await start({ data: { GET: ok() }, origin: () => 'https://promptpit.onrender.com' })
    for (const pathname of ['/', '/api/data/x', '/api/nope']) {
      expect((await send(pathname)).headers['strict-transport-security'], pathname).toBe(securityHeaders(hsts)['Strict-Transport-Security'])
    }
    for (const origin of ['http://localhost:3000', 'http://127.0.0.1:5174', 'https://localhost:3000']) {
      await new Promise<void>((resolve) => server!.close(() => resolve()))
      await start({ data: { GET: ok() }, origin: () => origin })
      expect((await send('/')).headers['strict-transport-security'], origin).toBeUndefined()
      expect((await send('/api/data/x')).headers['strict-transport-security'], origin).toBeUndefined()
    }
  })

  it('names ws: for an http origin and no socket origin while the configuration is incomplete (RC.9)', async () => {
    await start({ data: { GET: ok() }, origin: () => 'http://localhost:3000', blobOrigin: () => undefined })
    expect(String((await send('/')).headers['content-security-policy'])).toContain("connect-src 'self' ws://localhost:3000;")
    await new Promise<void>((resolve) => server!.close(() => resolve()))
    await start({
      data: { GET: ok() },
      origin: () => {
        throw new Error('not configured')
      },
      blobOrigin: () => undefined,
    })
    expect(String((await send('/')).headers['content-security-policy'])).toContain("connect-src 'self';")
  })
})

describe('client IP', () => {
  it('replaces a client X-Real-IP with the rightmost X-Forwarded-For entry and drops x-vercel-forwarded-for', async () => {
    const seen: Request[] = []
    await start({ data: { GET: async (r) => (seen.push(r), Response.json({ data: 1 })) } })
    await send('/api/data/me', {
      headers: { 'X-Real-IP': '1.2.3.4', 'X-Forwarded-For': '9.9.9.9, 5.6.7.8', 'X-Vercel-Forwarded-For': '6.6.6.6' },
    })
    expect(seen[0]?.headers.get('x-real-ip')).toBe('5.6.7.8')
    expect(seen[0]?.headers.has('x-vercel-forwarded-for')).toBe(false)
  })

  it('uses the socket address without X-Forwarded-For, even when the client sends X-Real-IP', async () => {
    const seen: Request[] = []
    await start({ data: { GET: async (r) => (seen.push(r), Response.json({ data: 1 })) } })
    await send('/api/data/me', { headers: { 'X-Real-IP': '1.2.3.4', 'X-Vercel-Forwarded-For': '6.6.6.6' } })
    expect(seen[0]?.headers.get('x-real-ip')).toMatch(/^(::ffff:)?127\.0\.0\.1$/)
    expect(seen[0]?.headers.has('x-vercel-forwarded-for')).toBe(false)
  })
})

describe('request body cap', () => {
  const TOO_LARGE = { error: { code: 'payload_too_large', message: 'Request body too large' } }

  /** Sends a POST whose body is written in `chunks` with no Content-Length (chunked), and resolves with the answer. */
  function sendChunked(pathname: string, chunks: number, chunkSize = 64 * 1024): Promise<Raw> {
    return new Promise<Raw>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path: pathname, method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
        const parts: Buffer[] = []
        res.on('data', (chunk: Buffer) => parts.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts).toString() }))
      })
      req.on('error', reject)
      for (let i = 0; i < chunks; i++) req.write(Buffer.alloc(chunkSize, 0x61))
      req.end()
    })
  }

  /**
   * Declares a POST of `length` bytes and sends only the headers: a body the server refuses by its declared length is
   * answered before it is read, and writing it all would race the server closing the connection (ECONNRESET).
   */
  function declareOnly(pathname: string, length: number): Promise<Raw> {
    return new Promise<Raw>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path: pathname, method: 'POST', headers: { 'Content-Length': String(length) } }, (res) => {
        const parts: Buffer[] = []
        res.on('data', (chunk: Buffer) => parts.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts).toString() }))
      })
      req.on('error', reject)
      req.flushHeaders()
    })
  }

  it('is 1 MiB', () => {
    expect(MAX_BODY_BYTES).toBe(1_048_576)
  })

  it('answers a declared Content-Length over the cap with a JSON 413 before the handler runs', async () => {
    const handler = vi.fn(ok())
    await start({ auth: { POST: handler } })
    const raw = await new Promise<Raw>((resolve, reject) => {
      const req = httpRequest(
        { host: '127.0.0.1', port, path: '/api/auth/sign-up/email', method: 'POST', headers: { 'Content-Length': String(MAX_BODY_BYTES + 1) } },
        (res) => {
          const parts: Buffer[] = []
          res.on('data', (chunk: Buffer) => parts.push(chunk))
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts).toString() }))
        },
      )
      req.on('error', reject)
      req.flushHeaders() // headers only: the server must answer without waiting for the body
    })
    expect(raw.status).toBe(413)
    expect(raw.headers['content-type']).toBe('application/json; charset=utf-8')
    expect(JSON.parse(raw.body)).toEqual(TOO_LARGE)
    expectSecurityHeaders(raw)
    expect(handler).not.toHaveBeenCalled()
  })

  it('lets a declared Content-Length at the cap through', async () => {
    let length = 0
    await start({ auth: { POST: async (request) => ((length = (await request.arrayBuffer()).byteLength), Response.json({ data: 1 })) } })
    const raw = await send('/api/auth/sign-up/email', { method: 'POST', body: 'a'.repeat(MAX_BODY_BYTES) })
    expect(raw.status).toBe(200)
    expect(length).toBe(MAX_BODY_BYTES)
  })

  it('lets an image upload to the database store be as large as an image, and still stops anything else at 1 MiB', async () => {
    const UPLOAD = '/api/data/media/blob/uploads/abc?mime=image%2Fgif&max=2097152&exp=1&sig=x'
    let length = 0
    const handler = vi.fn(async (request: Request) => ((length = (await request.arrayBuffer()).byteLength), Response.json({ data: 1 })))
    await start({ data: { POST: handler }, auth: { POST: handler } })
    const body = 'a'.repeat(1_900_000)
    const raw = await send(UPLOAD, { method: 'POST', body })
    expect(raw.status).toBe(200)
    expect(length).toBe(1_900_000)
    // The same size to another route, and to a lookalike path, is refused before the handler runs.
    handler.mockClear()
    expect((await declareOnly('/api/auth/sign-up/email', body.length)).status).toBe(413)
    expect((await declareOnly('/api/data/media/blob/media/abc', body.length)).status).toBe(413)
    expect((await declareOnly('/api/data/media/uploads', body.length)).status).toBe(413)
    expect(handler).not.toHaveBeenCalled()
    // Past the image cap (2 MiB + 64 KiB) even this path is refused, declared or chunked.
    expect((await declareOnly(UPLOAD, MEDIA_UPLOAD_BODY_LIMIT + 1)).status).toBe(413)
    expect(handler).not.toHaveBeenCalled()
    expect((await sendChunked(UPLOAD, 34)).status).toBe(413) // 34 * 64 KiB = 2.125 MiB, no declared length
  })

  it('passes a chunked body under the cap through intact', async () => {
    let length = 0
    await start({ auth: { POST: async (request) => ((length = (await request.text()).length), Response.json({ data: 1 })) } })
    const raw = await sendChunked('/api/auth/sign-up/email', 8)
    expect(raw.status).toBe(200)
    expect(length).toBe(8 * 64 * 1024)
  })

  it('stops a chunked body past the cap: the read fails, the answer is a JSON 413, and the next request is served', async () => {
    const outcomes: string[] = []
    await start({
      auth: {
        GET: ok({ data: 'still up' }),
        // As Better Auth does: read the whole body as JSON, with no limit of its own. The failure is left to createApp.
        POST: async (request) => {
          try {
            await request.json()
            outcomes.push('read')
          } catch (error) {
            outcomes.push('rejected')
            throw error
          }
          return Response.json({ data: 1 })
        },
      },
    })
    const raw = await sendChunked('/api/auth/sign-up/email', 20) // 1.25 MiB
    expect(raw.status).toBe(413)
    expect(JSON.parse(raw.body)).toEqual(TOO_LARGE)
    expectSecurityHeaders(raw)
    expect(outcomes).toEqual(['rejected'])
    expect((await send('/api/auth/get-session')).status).toBe(200)
  })

  it('answers 413 even when the handler catches the failed read and answers something else', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await start({
      data: {
        POST: async (request) => {
          try {
            await request.text()
          } catch {
            return Response.json({ error: { code: 'invalid_input', message: 'x' } }, { status: 400 })
          }
          return Response.json({ data: 1 })
        },
      },
    })
    const raw = await sendChunked('/api/data/posts', 20)
    expect(raw.status).toBe(413)
    expect(JSON.parse(raw.body)).toEqual(TOO_LARGE)
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('a client that goes away', () => {
  it('survives an aborted POST body and serves the next request', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let reached!: () => void
    const handlerReached = new Promise<void>((resolve) => (reached = resolve))
    let settled!: (outcome: string) => void
    const handlerSettled = new Promise<string>((resolve) => (settled = resolve))
    await start({
      data: {
        GET: ok({ data: 'still up' }),
        // The read rejects when the client aborts; the rejection is left to reach createApp.
        POST: async (request) => {
          reached()
          const body = request.text()
          body.then(
            () => settled('read'),
            () => settled('rejected'),
          )
          await body
          return Response.json({ data: 1 })
        },
      },
    })
    const req = httpRequest({ host: '127.0.0.1', port, path: '/api/data/posts', method: 'POST', headers: { 'Content-Length': '1000' } })
    req.on('error', () => {})
    req.write('{"caption":"half')
    await handlerReached
    req.destroy()
    expect(await handlerSettled).toBe('rejected')
    const next = await send('/api/data/posts')
    expect(next.status).toBe(200)
    expect(JSON.parse(next.body)).toEqual({ data: 'still up' })
  })

  it('survives an aborted body on a GET and serves the next request', async () => {
    let closed!: () => void
    const serverSawClose = new Promise<void>((resolve) => (closed = resolve))
    await start({
      data: {
        GET: async (request) => {
          if (new URL(request.url).pathname.endsWith('/slow')) {
            await serverSawClose
          }
          return Response.json({ data: 'still up' })
        },
      },
    })
    server!.on('request', (req) => req.on('close', () => closed()))
    const req = httpRequest({ host: '127.0.0.1', port, path: '/api/data/slow', method: 'GET', headers: { 'Content-Length': '1000' } })
    req.on('error', () => {})
    req.write('partial')
    await new Promise((resolve) => setTimeout(resolve, 50))
    req.destroy()
    await serverSawClose
    const next = await send('/api/data/ok')
    expect(next.status).toBe(200)
  })

  it('survives a socket destroyed while the response is written, and serves the next request', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let reached!: () => void
    const handlerReached = new Promise<void>((resolve) => (reached = resolve))
    let gone!: () => void
    const clientGone = new Promise<void>((resolve) => (gone = resolve))
    let written!: () => void
    const responseWritten = new Promise<void>((resolve) => (written = resolve))
    await start({
      data: {
        GET: async (request) => {
          if (!new URL(request.url).pathname.endsWith('/big')) return Response.json({ data: 'still up' })
          reached()
          await clientGone
          const body = new ReadableStream<Uint8Array>({
            pull(controller) {
              controller.enqueue(new Uint8Array(64 * 1024))
              controller.close()
              setTimeout(written, 50)
            },
          })
          return new Response(body, { headers: { 'Content-Type': 'application/octet-stream' } })
        },
      },
    })
    server!.on('request', (req) => req.socket.on('close', () => gone()))
    const req = httpRequest({ host: '127.0.0.1', port, path: '/api/data/big', method: 'GET' })
    req.on('error', () => {})
    req.end()
    await handlerReached
    req.destroy()
    await responseWritten
    const next = await send('/api/data/ok')
    expect(next.status).toBe(200)
  })
})
