import { describe, expect, it, vi } from 'vitest'
import { DataError } from '../../shared/domain/errors.ts'
import { json } from '../_lib/http.ts'
import { createRouter, type Route, resolveRoutePath, type RouteCtx } from './router.ts'

const ORIGIN = 'https://app.test'

function setup() {
  const seen: RouteCtx[] = []
  const record = (value: unknown) => async (ctx: RouteCtx) => {
    seen.push(ctx)
    return json(value)
  }
  const routes: Route[] = [
    { method: 'GET', path: '/posts/:id', handler: record('get-post') },
    { method: 'POST', path: '/posts/:id', handler: record('post-post') },
    { method: 'GET', path: '/posts/:id/comments', handler: record('comments') },
    { method: 'GET', path: '/me', handler: record('me') },
    { method: 'POST', path: '/me/name', handler: record('rename') },
    { method: 'GET', path: '/', handler: record('root') },
    { method: 'GET', path: '/cached', handler: async () => json(1, { sMaxAge: 60 }) },
    {
      method: 'GET',
      path: '/boom',
      handler: async () => {
        throw new DataError('conflict', 'taken', 'handle_taken')
      },
    },
  ]
  return { seen, router: createRouter(routes) }
}

const get = (path: string) => new Request(`${ORIGIN}${path}`)
const send = (method: string, path: string, headers: Record<string, string> = { origin: ORIGIN }) =>
  new Request(`${ORIGIN}${path}`, { method, headers, body: method === 'DELETE' ? null : '{}' })

describe('resolveRoutePath', () => {
  const resolve = (url: string) => resolveRoutePath(new URL(url))

  it('reads the direct shape from the pathname', () => {
    expect(resolve(`${ORIGIN}/api/data/posts/abc?x=1`)?.path).toBe('/posts/abc')
    expect(resolve(`${ORIGIN}/api/data/`)?.path).toBe('/')
    expect(resolve(`${ORIGIN}/api/data`)?.path).toBe('/')
    expect(resolve(`${ORIGIN}/api/data/posts/`)?.path).toBe('/posts')
  })

  it('reads the rewritten shape from __path and strips it', () => {
    const resolved = resolve(`${ORIGIN}/api/data?__path=posts%2Fabc&q=1`)
    expect(resolved?.path).toBe('/posts/abc')
    expect(resolved?.url.searchParams.has('__path')).toBe(false)
    expect(resolved?.url.searchParams.get('q')).toBe('1')
    expect(resolve(`${ORIGIN}/api/data?__path=`)?.path).toBe('/')
  })

  it('ignores a client-supplied __path when the pathname already names the route', () => {
    const resolved = resolve(`${ORIGIN}/api/data/posts/abc?__path=me`)
    expect(resolved?.path).toBe('/posts/abc')
    expect(resolved?.url.searchParams.has('__path')).toBe(false)
  })

  it('is undefined outside /api/data', () => {
    expect(resolve(`${ORIGIN}/api/datafoo`)).toBeUndefined()
    expect(resolve(`${ORIGIN}/api/auth/x`)).toBeUndefined()
    expect(resolve(`${ORIGIN}/posts`)).toBeUndefined()
  })
})

describe('createRouter', () => {
  it('matches /posts/:id and passes params', async () => {
    const { router, seen } = setup()
    const res = await router(get('/api/data/posts/abc'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: 'get-post' })
    expect(seen[0]?.params).toEqual({ id: 'abc' })
  })

  it('decodes params', async () => {
    const { router, seen } = setup()
    await router(get('/api/data/posts/a%20b'))
    expect(seen[0]?.params.id).toBe('a b')
  })

  it('answers 400 for a malformed percent escape', async () => {
    const { router } = setup()
    expect((await router(get('/api/data/posts/%E0%A4%A'))).status).toBe(400)
  })

  it('serves the root path', async () => {
    const { router } = setup()
    expect(await (await router(get('/api/data'))).json()).toEqual({ data: 'root' })
  })

  it('answers 404 for an unknown path', async () => {
    const { router } = setup()
    const res = await router(get('/api/data/posts/abc/x'))
    expect(res.status).toBe(404)
    expect(((await res.json()) as { error: { code: string; reason?: string } }).error.code).toBe('not_found')
    expect((await router(get('/api/data/nope'))).status).toBe(404)
    expect((await router(get('/api/other/me'))).status).toBe(404)
  })

  it('answers 405 with Allow for a known path and another method', async () => {
    const { router } = setup()
    const res = await router(send('DELETE', '/api/data/me'))
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET')
    const both = await router(send('PUT', '/api/data/posts/abc'))
    expect(both.status).toBe(405)
    expect(both.headers.get('Allow')).toBe('GET, POST')
  })

  it('refuses a POST without Origin before the handler runs', async () => {
    const { router, seen } = setup()
    const res = await router(send('POST', '/api/data/me/name', {}))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: expect.objectContaining({ code: 'bad_origin', reason: 'bad_origin' }) })
    expect(seen).toHaveLength(0)
  })

  it('refuses a foreign Origin, and a cross-origin attempt at an unknown path too', async () => {
    const { router, seen } = setup()
    expect((await router(send('POST', '/api/data/me/name', { origin: 'https://evil.test' }))).status).toBe(403)
    expect((await router(send('POST', '/api/data/nope', { origin: 'https://evil.test' }))).status).toBe(403)
    expect(seen).toHaveLength(0)
  })

  it('lets a same-origin POST reach the handler', async () => {
    const { router, seen } = setup()
    const res = await router(send('POST', '/api/data/me/name'))
    expect(res.status).toBe(200)
    expect(seen).toHaveLength(1)
  })

  it('accepts an allowed foreign origin', async () => {
    const seen: string[] = []
    const router = createRouter(
      [{ method: 'POST', path: '/x', handler: async () => (seen.push('x'), json(1)) }],
      { allowedOrigins: () => ['https://alias.test', ''] },
    )
    expect((await router(send('POST', '/api/data/x', { origin: 'https://alias.test' }))).status).toBe(200)
    expect(seen).toEqual(['x'])
  })

  it('lets a GET without Origin through', async () => {
    const { router } = setup()
    expect((await router(get('/api/data/me'))).status).toBe(200)
  })

  it('adds no-store unless the handler set a Cache-Control', async () => {
    const { router } = setup()
    expect((await router(get('/api/data/me'))).headers.get('Cache-Control')).toBe('no-store')
    expect((await router(get('/api/data/cached'))).headers.get('Cache-Control')).toBe('public, s-maxage=60')
    expect((await router(get('/api/data/nope'))).headers.get('Cache-Control')).toBe('no-store')
  })

  it('maps a thrown DataError through handle()', async () => {
    const { router } = setup()
    const res = await router(get('/api/data/boom'))
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: { code: string; reason?: string } }).error.reason).toBe('handle_taken')
  })

  it('does not call a handler for the wrong method', async () => {
    const handler = vi.fn(async () => json(1))
    const router = createRouter([{ method: 'GET', path: '/a', handler }])
    await router(send('POST', '/api/data/a'))
    expect(handler).not.toHaveBeenCalled()
  })

  describe('rewritten shape (/api/data/:path* -> /api/data?__path=:path*, no longer sent in production)', () => {
    it('routes by __path and hides it from ctx.url', async () => {
      const { router, seen } = setup()
      const res = await router(get('/api/data?__path=posts%2Fabc%2Fcomments&limit=5'))
      expect(await res.json()).toEqual({ data: 'comments' })
      expect(seen[0]?.params).toEqual({ id: 'abc' })
      expect(seen[0]?.url.searchParams.has('__path')).toBe(false)
      expect(seen[0]?.url.searchParams.get('limit')).toBe('5')
    })

    it('also routes a single-segment and an empty __path', async () => {
      const { router } = setup()
      expect(await (await router(get('/api/data?__path=me'))).json()).toEqual({ data: 'me' })
      expect(await (await router(get('/api/data?__path='))).json()).toEqual({ data: 'root' })
    })

    it('applies the Origin rule too', async () => {
      const { router, seen } = setup()
      expect((await router(send('POST', '/api/data?__path=me%2Fname', {}))).status).toBe(403)
      expect((await router(send('POST', '/api/data?__path=me%2Fname'))).status).toBe(200)
      expect(seen).toHaveLength(1)
    })
  })

  it('ignores a client-supplied __path on a direct request', async () => {
    const { router, seen } = setup()
    const res = await router(get('/api/data/posts/abc?__path=me'))
    expect(await res.json()).toEqual({ data: 'get-post' })
    expect(seen[0]?.params.id).toBe('abc')
    expect(seen[0]?.url.searchParams.has('__path')).toBe(false)
  })
})

describe('HEAD', () => {
  it('serves a GET route with the status and headers but no body, and needs no Origin', async () => {
    const { router, seen } = setup()
    const res = await router(new Request(`${ORIGIN}/api/data/cached`, { method: 'HEAD' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, s-maxage=60')
    expect(await res.text()).toBe('')
    const me = await router(new Request(`${ORIGIN}/api/data/me`, { method: 'HEAD' }))
    expect(me.status).toBe(200)
    expect(me.headers.get('Cache-Control')).toBe('no-store')
    expect(seen).toHaveLength(1)
  })

  it('answers 404 without a body for an unknown path, and never reaches a POST-only route', async () => {
    const { router, seen } = setup()
    const missing = await router(new Request(`${ORIGIN}/api/data/nope`, { method: 'HEAD' }))
    expect(missing.status).toBe(404)
    expect(await missing.text()).toBe('')
    const postOnly = await router(new Request(`${ORIGIN}/api/data/me/name`, { method: 'HEAD' }))
    expect(postOnly.status).toBe(405)
    expect(seen).toHaveLength(0)
  })
})

describe('one decoding in both shapes', () => {
  const ids = ['x%41', 'x%2541', '100%', 'a b', 'שלום', 'a+b', 'a&b=c', 'a#b', 'a?b']

  it.each(ids)('gives the same params for %s', async (id) => {
    const { router, seen } = setup()
    const direct = await router(get(`/api/data/posts/${encodeURIComponent(id)}`))
    // The rewrite puts the wire-form path into the query as is (unverified until M10.2), so `%` stays a escape.
    const rewritten = await router(get(`/api/data?__path=posts/${encodeURIComponent(id)}`))
    expect(direct.status).toBe(200)
    expect(rewritten.status).toBe(200)
    expect(seen).toHaveLength(2)
    expect(seen[0]?.params.id).toBe(id)
    expect(seen[1]?.params.id).toBe(id)
  })

  it('decodes the wire form x%2541 to x%41 in both shapes, not to xA', async () => {
    const { router, seen } = setup()
    await router(get('/api/data/posts/x%2541'))
    await router(get('/api/data?__path=posts/x%2541'))
    expect(seen.map((ctx) => ctx.params.id)).toEqual(['x%41', 'x%41'])
  })

})

// A literal `..` or `%2e%2e` in a direct URL never reaches the router: the URL parser resolves it first.
describe('dot and empty segments', () => {
  it.each([
    '/api/data?__path=../..',
    '/api/data?__path=%2F%2Fevil',
    '/api/data?__path=//evil',
    '/api/data?__path=posts%2F..',
    '/api/data?__path=posts/..',
    '/api/data?__path=posts%2F.',
    '/api/data?__path=posts%2F%2E%2E%2Fme',
    '/api/data/posts//abc',
    '/api/data//me',
  ])('answers 404 for %s', async (url) => {
    const { router, seen } = setup()
    const res = await router(get(url))
    expect(res.status).toBe(404)
    expect(seen).toHaveLength(0)
  })
})

describe('repeated __path', () => {
  it('uses the first value, the rewrite\'s', () => {
    expect(resolveRoutePath(new URL(`${ORIGIN}/api/data?__path=posts&__path=me`))?.path).toBe('/posts')
  })
})
