// GET /api/data/link-preview (PLAN M7.1, SPEC §6.6, §8.5), mounted in the data router. The session is a stub auth (no
// database); the previewed sites are msw handlers, so nothing reaches the network.
import { delay, HttpResponse } from 'msw'
import { http } from 'msw/http'
import { describe, expect, it, vi } from 'vitest'
import { LinkPreviewSchema } from '../../shared/api.ts'
import type { Auth } from '../_auth/auth.ts'
import { createRouter } from '../_data/router.ts'
import type { RouteDeps } from '../_data/routes/deps.ts'
import { createDataRoutes } from '../_data/routes/index.ts'
import { linkPreviewFor } from './link-preview.ts'
import { server as msw } from '../_test/setup.ts'

const APP = 'https://app.test'
const HTML = { 'Content-Type': 'text/html; charset=utf-8' }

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
  const preview = (url: string) => router(new Request(`${APP}/api/data/link-preview?url=${encodeURIComponent(url)}`))
  return { router, preview, getSession }
}

const errorOf = async (response: Response) => ((await response.json()) as { error: { code: string } }).error
const dataOf = async (response: Response) => ((await response.json()) as { data: Record<string, unknown> }).data

function countRequests() {
  const urls: string[] = []
  const listener = ({ request }: { request: Request }) => urls.push(request.url)
  msw.events.on('request:start', listener)
  return { urls, stop: () => msw.events.removeListener('request:start', listener) }
}

const OG_PAGE = `<!doctype html><html><head>
  <title>Doc title</title>
  <meta property="og:title" content="Prompt patterns">
  <meta property="og:description" content="Ten prompts that work.">
  <meta property="og:image" content="/img/cover.png">
  <meta property="og:site_name" content="Site">
</head><body><h1>Body</h1></body></html>`

describe('GET /api/data/link-preview', () => {
  it('answers 401 unauthenticated without a session, and makes no outbound request', async () => {
    const { preview } = setup(false)
    const log = countRequests()
    const response = await preview('https://site.test/post')
    log.stop()
    expect(response.status).toBe(401)
    expect((await errorOf(response)).code).toBe('unauthenticated')
    expect(log.urls).toEqual([])
  })

  it('answers the parsed og tags, with private max-age=86400 caching', async () => {
    msw.use(http.get('https://site.test/post', () => new HttpResponse(OG_PAGE, { headers: HTML })))
    const response = await setup().preview('https://site.test/post')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=86400')
    const data = await dataOf(response)
    expect(data).toEqual({
      url: 'https://site.test/post',
      title: 'Prompt patterns',
      description: 'Ten prompts that work.',
      image: 'https://site.test/img/cover.png',
      siteName: 'Site',
      favicon: 'https://site.test/favicon.ico',
      fetchedAt: expect.any(String),
    })
    expect(LinkPreviewSchema.safeParse(data).success).toBe(true)
  })

  it('keeps the pasted address through a redirecting shortener; relative URLs resolve against the final page', async () => {
    msw.use(
      http.get('https://short.test/x', () => HttpResponse.redirect('https://cdn.test/articles/one', 301)),
      http.get('https://cdn.test/articles/one', () => new HttpResponse(OG_PAGE.replace('/img/cover.png', 'cover.png'), { headers: HTML })),
    )
    const data = await dataOf(await setup().preview('https://short.test/x'))
    expect(data.url).toBe('https://short.test/x')
    expect(data.image).toBe('https://cdn.test/articles/cover.png')
    expect(data.favicon).toBe('https://cdn.test/favicon.ico')
  })

  it('keeps the pasted address for a redirect to a page that is not HTML', async () => {
    msw.use(
      http.get('https://short.test/doc', () => HttpResponse.redirect('https://files.test/doc.pdf', 302)),
      http.get('https://files.test/doc.pdf', () => new HttpResponse('%PDF', { headers: { 'Content-Type': 'application/pdf' } })),
    )
    expect(await dataOf(await setup().preview('https://short.test/doc'))).toEqual({ url: 'https://short.test/doc', fetchedAt: expect.any(String) })
  })

  it('ignores the fragment for caching and the fetch, and answers each request with its own fragment', async () => {
    const upstream = vi.fn()
    msw.use(
      http.get('https://frag.test/post', () => {
        upstream()
        return new HttpResponse(OG_PAGE, { headers: HTML })
      }),
    )
    const { preview } = setup()
    expect((await dataOf(await preview('https://frag.test/post#a'))).url).toBe('https://frag.test/post#a')
    expect((await dataOf(await preview('https://frag.test/post#b'))).url).toBe('https://frag.test/post#b')
    expect((await dataOf(await preview('https://frag.test/post'))).url).toBe('https://frag.test/post')
    expect(upstream).toHaveBeenCalledTimes(1)
  })

  it('answers 400 invalid_input, without a request, when the normalized address is over 2048 characters', async () => {
    const log = countRequests()
    // 700 "é" are 707 characters as typed, but 4,200 once percent-encoded.
    const response = await setup().preview(`https://site.test/${'é'.repeat(700)}`)
    log.stop()
    expect(response.status).toBe(400)
    expect((await errorOf(response)).code).toBe('invalid_input')
    expect(log.urls).toEqual([])
  })

  it('answers 502 upstream_error, not cached, when a redirect lands on an address over 2048 characters', async () => {
    const long = `https://site.test/${'a'.repeat(2100)}`
    msw.use(
      http.get('https://longhop.test/', () => HttpResponse.redirect(long, 302)),
      http.get(long, () => new HttpResponse(OG_PAGE, { headers: HTML })),
    )
    const response = await setup().preview('https://longhop.test/')
    expect(response.status).toBe(502)
    expect((await errorOf(response)).code).toBe('upstream_error')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('reads only the <head>: tags after </head> are not seen', async () => {
    msw.use(
      http.get('https://late.test/', () =>
        new HttpResponse('<html><head><title>Head</title></head><body><meta property="og:title" content="Late"></body></html>', {
          headers: HTML,
        }),
      ),
    )
    expect((await dataOf(await setup().preview('https://late.test/'))).title).toBe('Head')
  })

  it('answers a minimal preview for a text/plain response', async () => {
    msw.use(http.get('https://site.test/notes.txt', () => new HttpResponse('<title>Not HTML</title>', { headers: { 'Content-Type': 'text/plain' } })))
    const response = await setup().preview('https://site.test/notes.txt')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=86400')
    expect(await dataOf(response)).toEqual({ url: 'https://site.test/notes.txt', fetchedAt: expect.any(String) })
  })

  it('refuses an address with credentials, and strips them from a redirect target', async () => {
    const refused = await setup().preview('https://me:secret@site.test/post')
    expect(refused.status).toBe(400)
    expect((await errorOf(refused)).code).toBe('invalid_input')

    msw.use(
      http.get('https://jump.test/', () => HttpResponse.redirect('https://me:secret@site.test/post', 302)),
      http.get('https://site.test/post', () => new HttpResponse(OG_PAGE, { headers: HTML })),
    )
    const data = await dataOf(await setup().preview('https://jump.test/'))
    expect(data.url).toBe('https://jump.test/')
    expect(data.image).toBe('https://site.test/img/cover.png')
    expect(JSON.stringify(data)).not.toContain('secret')
  })

  it.each(['http://192.168.0.1/', 'http://127.0.0.1:5173/', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/'])(
    'answers 400 blocked_url for %s, without a request',
    async (url) => {
      const log = countRequests()
      const response = await setup().preview(url)
      log.stop()
      expect(response.status).toBe(400)
      expect((await errorOf(response)).code).toBe('blocked_url')
      expect(log.urls).toEqual([])
    },
  )

  it('answers 400 blocked_url when a redirect points at a private address', async () => {
    msw.use(http.get('https://hop.test/', () => HttpResponse.redirect('http://10.0.0.5/admin', 302)))
    const response = await setup().preview('https://hop.test/')
    expect(response.status).toBe(400)
    expect((await errorOf(response)).code).toBe('blocked_url')
  })

  it('answers 502 upstream_error, not cached, for a network failure or an error status (also a text/plain one)', async () => {
    msw.use(
      http.get('https://down.test/', () => HttpResponse.error()),
      http.get('https://missing.test/', () => new HttpResponse('<title>Not found</title>', { status: 404, headers: HTML })),
      http.get('https://plain404.test/', () => new HttpResponse('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } })),
    )
    const { preview } = setup()
    for (const url of ['https://down.test/', 'https://missing.test/', 'https://plain404.test/']) {
      const response = await preview(url)
      expect(response.status).toBe(502)
      expect((await errorOf(response)).code).toBe('upstream_error')
      expect(response.headers.get('Cache-Control')).toBe('no-store')
    }
  })

  it.each([
    'https://github.com/mdn/dom-examples',
    'https://github.com/mdn/dom-examples/tree/main/src',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://vimeo.com/76979871',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
    'https://player.vimeo.com/video/76979871',
  ])('answers 400 invalid_input for %s (it has its own card), without a request', async (url) => {
    const log = countRequests()
    const response = await setup().preview(url)
    log.stop()
    expect(response.status).toBe(400)
    expect((await errorOf(response)).code).toBe('invalid_input')
    expect(log.urls).toEqual([])
  })

  it.each(['https://www.youtube.com/@channel', 'https://www.youtube.com/playlist?list=PL1', 'https://vimeo.com/channels/staffpicks'])(
    'previews %s: a video host address that is not a video has no player',
    async (url) => {
      msw.use(http.get(url, () => new HttpResponse(OG_PAGE, { headers: HTML })))
      expect((await setup().preview(url)).status).toBe(200)
    },
  )

  it('still previews a GitHub page that is not a repository', async () => {
    msw.use(http.get('https://github.com/features/copilot', () => new HttpResponse(OG_PAGE, { headers: HTML })))
    expect((await setup().preview('https://github.com/features/copilot')).status).toBe(200)
  })

  it.each([
    ['empty', ''],
    ['ftp', 'ftp://site.test/'],
    ['javascript', 'javascript:alert(1)'],
    ['not a URL', 'not a url'],
    ['over 2048 characters', `https://site.test/${'a'.repeat(2100)}`],
  ])('answers 400 invalid_input for a url that is %s', async (_label, url) => {
    const response = await setup().preview(url)
    expect(response.status).toBe(400)
    expect((await errorOf(response)).code).toBe('invalid_input')
  })

  it('serves a repeat from its cache, and two parallel misses make one upstream call', async () => {
    const upstream = vi.fn()
    msw.use(
      http.get('https://once.test/', async () => {
        upstream()
        await delay(30)
        return new HttpResponse(OG_PAGE, { headers: HTML })
      }),
    )
    const { preview } = setup()
    const [a, b] = await Promise.all([preview('https://once.test/'), preview('https://once.test/')])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    const c = await preview('https://once.test/')
    expect((await dataOf(c)).title).toBe('Prompt patterns')
    expect(upstream).toHaveBeenCalledTimes(1)
  })

  it('does not cache a failure: the next request tries again', async () => {
    let calls = 0
    msw.use(
      http.get('https://flaky.test/', () => {
        calls += 1
        return calls === 1 ? HttpResponse.error() : new HttpResponse(OG_PAGE, { headers: HTML })
      }),
    )
    const { preview } = setup()
    expect((await preview('https://flaky.test/')).status).toBe(502)
    expect((await preview('https://flaky.test/')).status).toBe(200)
  })

  it('is GET only', async () => {
    const { router } = setup()
    const post = await router(new Request(`${APP}/api/data/link-preview?url=x`, { method: 'POST', headers: { Origin: APP } }))
    expect(post.status).toBe(405)
  })
})

describe('linkPreviewFor (what a Link post stores, PLAN M7.2)', () => {
  const deps = (linkPreview?: RouteDeps['linkPreview']): RouteDeps => ({
    db: () => {
      throw new Error('db opened')
    },
    auth: () => ({}) as Auth,
    ...(linkPreview ? { linkPreview } : {}),
  })
  const page = (url: string) => ({ url, title: 'T', fetchedAt: '2026-12-12T10:00:00.000Z' })

  it('answers the lookup under the address as URL writes it, and answers a repeat from the cache of its route set', async () => {
    msw.use(http.get('https://site.test/post', () => new HttpResponse(OG_PAGE, { headers: HTML })))
    const shared = deps()
    const log = countRequests()
    const preview = await linkPreviewFor(shared)('https://site.test/post')
    expect(preview).toMatchObject({ url: 'https://site.test/post', title: 'Prompt patterns' })
    // The same deps object: a second ask is answered from the cache.
    await linkPreviewFor(shared)('https://site.test/post')
    expect(log.urls.filter((u) => u === 'https://site.test/post')).toHaveLength(1)
    log.stop()
  })

  it('gives undefined for a repository, a video, a blocked address, a failure and a lookup that does not answer in time', async () => {
    const lookup = vi.fn(async (url: string) => page(url))
    const preview = linkPreviewFor(deps(lookup))
    expect(await preview('https://github.com/mdn/dom-examples')).toBeUndefined()
    expect(await preview('https://youtu.be/dQw4w9WgXcQ')).toBeUndefined()
    expect(lookup).not.toHaveBeenCalled()
    expect(await preview('https://site.test/a')).toMatchObject({ title: 'T' })
    expect(await linkPreviewFor(deps(async () => Promise.reject(new Error('down'))))('https://site.test/a')).toBeUndefined()
    expect(await linkPreviewFor(deps())('http://127.0.0.1/')).toBeUndefined()

    vi.useFakeTimers()
    try {
      const pending = linkPreviewFor(deps(() => new Promise(() => {})))('https://site.test/slow')
      await vi.advanceTimersByTimeAsync(4001)
      expect(await pending).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})
