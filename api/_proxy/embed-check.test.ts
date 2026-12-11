// GET /api/data/embed-check (PLAN M6.2, SPEC §6.5.5, §8.5), mounted in the data router. The session is a stub auth (no
// database); the framed sites are msw handlers, so nothing reaches the network.
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import { describe, expect, it, vi } from 'vitest'
import type { Auth } from '../_auth/auth.ts'
import { createRouter } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { createDataRoutes } from '../_data/routes/index.ts'
import { server as msw } from '../_test/setup.ts'

const APP = 'https://app.test'

function setup(signedIn = true) {
  const getSession = vi.fn(async () =>
    signedIn ? { user: { id: 'u1', email: 'a@x.io', role: 'user', banned: false, emailVerified: true } } : null,
  )
  const deps: RouteDeps = {
    db: () => {
      throw new Error('db opened')
    },
    auth: () => ({ api: { getSession } }) as unknown as Auth,
  }
  const router = createRouter(createDataRoutes(deps))
  const check = (url: string) => router(new Request(`${APP}/api/data/embed-check?url=${encodeURIComponent(url)}`))
  return { router, check, getSession }
}

const errorOf = async (response: Response) => ((await response.json()) as { error: { code: string } }).error

function countRequests() {
  const urls: string[] = []
  const listener = ({ request }: { request: Request }) => urls.push(request.url)
  msw.events.on('request:start', listener)
  return { urls, stop: () => msw.events.removeListener('request:start', listener) }
}

describe('GET /api/data/embed-check', () => {
  it('answers 401 unauthenticated without a session, and makes no outbound request', async () => {
    const { check } = setup(false)
    const log = countRequests()
    const response = await check('https://site.test/')
    log.stop()
    expect(response.status).toBe(401)
    expect((await errorOf(response)).code).toBe('unauthenticated')
    expect(log.urls).toEqual([])
  })

  it('answers an embeddable site with private max-age=3600 caching', async () => {
    msw.use(http.get('https://site.test/', () => new HttpResponse('<html></html>', { headers: { 'Content-Type': 'text/html' } })))
    const response = await setup().check('https://site.test/')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=3600')
    expect(await response.json()).toEqual({ data: { embeddable: true, finalUrl: 'https://site.test/' } })
  })

  it('reports X-Frame-Options and CSP frame-ancestors refusals, after redirects', async () => {
    msw.use(
      http.get('https://xfo.test/', () => new HttpResponse('', { headers: { 'X-Frame-Options': 'SAMEORIGIN' } })),
      http.get('https://moved.test/', () => HttpResponse.redirect('https://csp.test/app', 302)),
      http.get('https://csp.test/app', () => new HttpResponse('', { headers: { 'Content-Security-Policy': "frame-ancestors 'self'" } })),
    )
    const { check } = setup()
    expect(await (await check('https://xfo.test/')).json()).toEqual({
      data: { embeddable: false, reason: 'x-frame-options', finalUrl: 'https://xfo.test/' },
    })
    expect(await (await check('https://moved.test/')).json()).toEqual({
      data: { embeddable: false, reason: 'csp-frame-ancestors', finalUrl: 'https://csp.test/app' },
    })
  })

  it('checks the policy against the app origin of the request', async () => {
    msw.use(http.get('https://partner.test/', () => new HttpResponse('', { headers: { 'Content-Security-Policy': `frame-ancestors ${APP}` } })))
    expect(((await (await setup().check('https://partner.test/')).json()) as { data: { embeddable: boolean } }).data.embeddable).toBe(true)
  })

  it('answers unreachable for a network failure, without caching it', async () => {
    msw.use(http.get('https://down.test/', () => HttpResponse.error()))
    const response = await setup().check('https://down.test/')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: { embeddable: false, reason: 'unreachable' } })
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('answers 400 blocked_url for a private address, without a request', async () => {
    const log = countRequests()
    const response = await setup().check('http://169.254.169.254/latest/meta-data')
    log.stop()
    expect(response.status).toBe(400)
    expect((await errorOf(response)).code).toBe('blocked_url')
    expect(log.urls).toEqual([])
  })

  it.each(['', 'ftp://site.test/', 'javascript:alert(1)', 'not a url'])('answers 400 invalid_input for url=%j', async (url) => {
    const response = await setup().check(url)
    expect(response.status).toBe(400)
    expect((await errorOf(response)).code).toBe('invalid_input')
  })

  it('serves a repeat from its cache, and two parallel misses make one upstream call', async () => {
    const upstream = vi.fn()
    msw.use(
      http.get('https://once.test/', async () => {
        upstream()
        await delay(30)
        return new HttpResponse('')
      }),
    )
    const { check } = setup()
    const [a, b] = await Promise.all([check('https://once.test/'), check('https://once.test/')])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    const c = await check('https://once.test/')
    expect(await c.json()).toEqual({ data: { embeddable: true, finalUrl: 'https://once.test/' } })
    expect(upstream).toHaveBeenCalledTimes(1)
  })

  it('is GET only', async () => {
    const { router } = setup()
    const post = await router(new Request(`${APP}/api/data/embed-check?url=x`, { method: 'POST', headers: { Origin: APP } }))
    expect(post.status).toBe(405)
  })
})
