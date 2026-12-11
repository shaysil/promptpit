import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API_METHODS, logFailure, sendJson, toRequest, writeResponse } from './adapter.ts'

let server: Server | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()))
  server = undefined
})

type Raw = { status: number; headers: Record<string, string | string[] | undefined>; body: string }

/** Runs `handler` in a real http server and sends one request to it. */
async function exchange(
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
  init: { method?: string; headers?: Record<string, string | string[]>; body?: string } = {},
): Promise<Raw> {
  server = createServer((req, res) => {
    void Promise.resolve(handler(req, res)).catch(() => res.end())
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return new Promise<Raw>((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path: '/x/y?q=1', method: init.method ?? 'GET', headers: init.headers },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString() }))
      },
    )
    req.on('error', reject)
    req.end(init.body)
  })
}

describe('toRequest', () => {
  it('takes the origin from the argument, never from Host', async () => {
    let seen: Request | undefined
    await exchange(
      (req, res) => {
        seen = toRequest(req, 'https://pp.onrender.com')
        res.end('ok')
      },
      { headers: { Host: 'evil.test' } },
    )
    expect(seen?.url).toBe('https://pp.onrender.com/x/y?q=1')
    expect(new URL(seen!.url).origin).toBe('https://pp.onrender.com')
    expect(seen?.headers.get('host')).toBe('evil.test')
  })

  it('uses the method and delivers a POST body as text', async () => {
    let method: string | undefined
    let text: string | undefined
    await exchange(
      async (req, res) => {
        const request = toRequest(req, 'http://localhost')
        method = request.method
        text = await request.text() // the body streams from the socket, so read it while the request is open
        res.end('ok')
      },
      { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'hello שלום' },
    )
    expect(method).toBe('POST')
    expect(text).toBe('hello שלום')
  })

  it('has no body for GET and HEAD', async () => {
    const seen: Request[] = []
    for (const method of ['GET', 'HEAD']) {
      await exchange(
        (req, res) => {
          seen.push(toRequest(req, 'http://localhost'))
          res.end()
        },
        { method },
      )
      await new Promise<void>((resolve) => server!.close(() => resolve()))
      server = undefined
    }
    expect(seen.map((r) => r.body)).toEqual([null, null])
  })

  it('appends repeated headers', () => {
    const req = { url: '/a', method: 'GET', headers: { 'x-multi': ['one', 'two'], accept: 'text/html', skipped: undefined } }
    const request = toRequest(req as unknown as IncomingMessage, 'http://localhost')
    expect(request.headers.get('x-multi')).toBe('one, two')
    expect(request.headers.get('accept')).toBe('text/html')
    expect(request.headers.has('skipped')).toBe(false)
  })

  it('defaults a missing url to /', () => {
    const request = toRequest({ method: 'GET', headers: {} } as unknown as IncomingMessage, 'https://pp.onrender.com')
    expect(request.url).toBe('https://pp.onrender.com/')
  })
})

describe('writeResponse', () => {
  it('keeps every Set-Cookie value', async () => {
    const response = new Response('body', { status: 201, headers: { 'Content-Type': 'text/plain' } })
    response.headers.append('Set-Cookie', 'a=1; Path=/; HttpOnly')
    response.headers.append('Set-Cookie', 'b=2; Path=/; Secure')
    const raw = await exchange((_req, res) => writeResponse(res, response, false))
    expect(raw.status).toBe(201)
    expect(raw.body).toBe('body')
    expect(raw.headers['content-type']).toBe('text/plain')
    expect(raw.headers['set-cookie']).toEqual(['a=1; Path=/; HttpOnly', 'b=2; Path=/; Secure'])
  })

  it('sends no body for HEAD', async () => {
    const raw = await exchange((_req, res) => writeResponse(res, new Response('not sent', { status: 200 }), true), { method: 'HEAD' })
    expect(raw.status).toBe(200)
    expect(raw.body).toBe('')
  })
})

describe('sendJson', () => {
  it('writes the error envelope with no-store and extra headers', async () => {
    const raw = await exchange((_req, res) => sendJson(res, 405, 'not_found', 'Method not allowed', { Allow: 'GET, HEAD' }))
    expect(raw.status).toBe(405)
    expect(raw.headers['content-type']).toBe('application/json; charset=utf-8')
    expect(raw.headers['cache-control']).toBe('no-store')
    expect(raw.headers.allow).toBe('GET, HEAD')
    expect(JSON.parse(raw.body)).toEqual({ error: { code: 'not_found', message: 'Method not allowed' } })
  })
})

describe('logFailure', () => {
  it('prints the name and never the message of an ordinary error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    logFailure('GET /api/data/feed', new TypeError('select * from users where email = secret@x.test'))
    expect(spy).toHaveBeenCalledTimes(1)
    const line = String(spy.mock.calls[0]?.[0])
    expect(line).toBe('[api] GET /api/data/feed failed (TypeError)')
    expect(line).not.toContain('secret')
  })

  it('prints the message of a ConfigError, which names a variable and never a value', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const error = new Error('DATABASE_URL is required')
    error.name = 'ConfigError'
    logFailure('GET /api/data/feed', error)
    expect(String(spy.mock.calls[0]?.[0])).toBe('[api] GET /api/data/feed failed (ConfigError): DATABASE_URL is required')
  })

  it('prints the type of a thrown non-error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    logFailure('POST /api/auth', 'boom')
    expect(String(spy.mock.calls[0]?.[0])).toBe('[api] POST /api/auth failed (string)')
  })
})

describe('API_METHODS', () => {
  it('lists the verbs a handler may export', () => {
    expect([...API_METHODS]).toEqual(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
  })
})
