import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ApiClientError, getJson } from './api-client'

const schema = z.strictObject({ n: z.number() })
const reply = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const failure = (status: number, code: string) => reply(status, { error: { code, message: 'x' } })

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => impl(String(input), init ?? {}))
  vi.stubGlobal('fetch', fn)
  return fn
}

afterEach(() => vi.unstubAllGlobals())

describe('getJson', () => {
  it('sends a same-origin credentialed GET and returns the validated data', async () => {
    const fetchFn = stubFetch(() => reply(200, { data: { n: 1 } }))
    await expect(getJson('/api/github/repo?owner=a&repo=b', schema)).resolves.toEqual({ n: 1 })
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit]
    expect(new URL(url).pathname).toBe('/api/github/repo')
    expect(new URL(url).search).toBe('?owner=a&repo=b')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('same-origin')
  })

  it('maps a 429 rate_limited body to ApiClientError rate_limited', async () => {
    stubFetch(() => failure(429, 'rate_limited'))
    await expect(getJson('/api/x', schema)).rejects.toMatchObject({ name: 'ApiClientError', code: 'rate_limited' })
  })

  it('maps a 401 to unauthenticated, with or without an error body', async () => {
    stubFetch(() => failure(401, 'unauthenticated'))
    await expect(getJson('/api/x', schema)).rejects.toMatchObject({ code: 'unauthenticated' })
    stubFetch(() => reply(401, 'nope'))
    await expect(getJson('/api/x', schema)).rejects.toMatchObject({ code: 'unauthenticated' })
  })

  it('keeps other server codes, and falls back to the status when the body is unreadable', async () => {
    stubFetch(() => failure(404, 'not_found'))
    await expect(getJson('/api/x', schema)).rejects.toMatchObject({ code: 'not_found' })
    stubFetch(() => failure(502, 'upstream_error'))
    await expect(getJson('/api/x', schema)).rejects.toMatchObject({ code: 'upstream_error' })
    stubFetch(() => reply(429, '<html>'))
    await expect(getJson('/api/x', schema)).rejects.toMatchObject({ code: 'rate_limited' })
    stubFetch(() => reply(500, '<html>'))
    await expect(getJson('/api/x', schema)).rejects.toMatchObject({ code: 'server_error' })
  })

  it('maps a fetch TypeError to network', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))
    const error = await getJson('/api/x', schema).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiClientError)
    expect(error).toMatchObject({ code: 'network' })
  })

  it('answers server_error when a 200 body fails the schema or is not JSON', async () => {
    stubFetch(() => reply(200, { data: { n: 'one' } }))
    await expect(getJson('/api/x', schema)).rejects.toMatchObject({ code: 'server_error' })
    stubFetch(() => reply(200, 'not json'))
    await expect(getJson('/api/x', schema)).rejects.toMatchObject({ code: 'server_error' })
  })

  it('passes an abort through unchanged', async () => {
    const controller = new AbortController()
    stubFetch((_url, init) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason))))
    const pending = getJson('/api/x', schema, { signal: controller.signal })
    controller.abort(new DOMException('aborted', 'AbortError'))
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
