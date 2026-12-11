// Safe fetch (PLAN M6.2, SPEC §8.5): the only way the server fetches a URL a member gave it. Outbound requests here are
// answered by msw (a fake host never reaches DNS) or by a real server on 127.0.0.1, which the fetch must refuse.
import type { LookupAddress } from 'node:dns'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { delay, HttpResponse, passthrough } from 'msw'
import { http } from 'msw/http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { server as msw } from '../_test/setup.ts'
import { BlockedUrlError, createValidatingLookup, isPublicAddress, SafeFetchError, safeFetch } from './safe-fetch.ts'

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '0.0.0.0',
    '100.64.0.1',
    '100.100.100.200',
    '192.0.0.1',
    '192.0.2.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.250',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    'fe80::1',
    'fe80::1%eth0',
    'fc00::1',
    'fd00:ec2::254',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '::127.0.0.1',
    '64:ff9b::a00:1',
    '64:ff9b:1::1',
    '2001:db8::1',
    '2001::1',
    '2002:a00:1::1',
    '100::1',
    'not-an-ip',
    '',
  ])('is false for %j', (ip) => {
    expect(isPublicAddress(ip)).toBe(false)
  })

  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8', '64:ff9b::808:808', '2002:808:808::1'])(
    'is true for %j',
    (ip) => {
      expect(isPublicAddress(ip)).toBe(true)
    },
  )
})

describe('createValidatingLookup', () => {
  type Resolve = NonNullable<Parameters<typeof createValidatingLookup>[0]>
  const fakeResolver = (addresses: LookupAddress[]): Resolve =>
    ((_host: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
      if (options.all) callback(null, addresses)
      else callback(null, addresses[0]!.address, addresses[0]!.family)
    }) as unknown as Resolve

  const run = (resolve: Resolve, all: boolean) =>
    new Promise<{ error: Error | null; address: unknown }>((done) => {
      createValidatingLookup(resolve)('site.test', { all }, (error, address) => done({ error, address }))
    })

  it('rejects a resolver result of 10.0.0.5', async () => {
    const result = await run(fakeResolver([{ address: '10.0.0.5', family: 4 }]), false)
    expect(result.error).toBeInstanceOf(BlockedUrlError)
  })

  it('rejects when any of several results is not public', async () => {
    const result = await run(
      fakeResolver([
        { address: '8.8.8.8', family: 4 },
        { address: '::1', family: 6 },
      ]),
      true,
    )
    expect(result.error).toBeInstanceOf(BlockedUrlError)
  })

  it('passes public results through, in both callback shapes', async () => {
    expect(await run(fakeResolver([{ address: '8.8.8.8', family: 4 }]), false)).toEqual({ error: null, address: '8.8.8.8' })
    const all = await run(fakeResolver([{ address: '2606:4700::1111', family: 6 }]), true)
    expect(all).toEqual({ error: null, address: [{ address: '2606:4700::1111', family: 6 }] })
  })

  it('passes a resolver error through', async () => {
    const failing = ((_h: string, _o: unknown, callback: (error: Error) => void) => callback(new Error('ENOTFOUND'))) as unknown as Resolve
    expect((await run(failing, false)).error?.message).toBe('ENOTFOUND')
  })
})

describe('safeFetch', () => {
  let local: Server | undefined
  afterEach(() => {
    local?.close()
    local = undefined
  })

  const seen = () => {
    const urls: string[] = []
    const listener = ({ request }: { request: Request }) => urls.push(request.url)
    msw.events.on('request:start', listener)
    return { urls, stop: () => msw.events.removeListener('request:start', listener) }
  }

  it.each(['http://127.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://2130706433/', 'http://169.254.169.254/latest/meta-data', 'ftp://x', 'file:///etc/passwd', 'not a url'])(
    'rejects %j with BlockedUrlError before any request',
    async (url) => {
      const log = seen()
      await expect(safeFetch(url)).rejects.toBeInstanceOf(BlockedUrlError)
      log.stop()
      expect(log.urls).toEqual([])
    },
  )

  it('returns the status, headers and body, and sends no cookie', async () => {
    let sent: Headers | undefined
    msw.use(
      http.get('https://site.test/page', ({ request }) => {
        sent = request.headers
        return new HttpResponse('<html><head><title>Hi</title></head></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY' },
        })
      }),
    )
    const result = await safeFetch('https://site.test/page')
    expect(result.status).toBe(200)
    expect(result.finalUrl).toBe('https://site.test/page')
    expect(result.headers.get('x-frame-options')).toBe('DENY')
    expect(result.body).toContain('<title>Hi</title>')
    expect(sent?.has('cookie')).toBe(false)
    expect(sent?.has('authorization')).toBe(false)
  })

  it('follows up to 3 redirects, re-validating each, and reports the final URL', async () => {
    msw.use(
      http.get('https://a.test/', () => HttpResponse.redirect('https://b.test/', 301)),
      http.get('https://b.test/', () => new HttpResponse(null, { status: 302, headers: { Location: '/two' } })),
      http.get('https://b.test/two', () => HttpResponse.redirect('http://c.test/end', 307)),
      http.get('http://c.test/end', () => new HttpResponse('done', { headers: { 'Content-Type': 'text/plain' } })),
    )
    const result = await safeFetch('https://a.test/')
    expect(result.finalUrl).toBe('http://c.test/end')
    expect(result.body).toBe('done')
  })

  it('rejects a 4th redirect', async () => {
    msw.use(
      http.get('https://r.test/:n', ({ params }) => HttpResponse.redirect(`https://r.test/${Number(params.n) + 1}`, 302)),
    )
    await expect(safeFetch('https://r.test/0')).rejects.toMatchObject({ name: 'SafeFetchError', reason: 'too_many_redirects' })
  })

  it('rejects a redirect to a private address without requesting it', async () => {
    const log = seen()
    msw.use(http.get('https://evil.test/', () => HttpResponse.redirect('http://10.0.0.1/', 302)))
    await expect(safeFetch('https://evil.test/')).rejects.toBeInstanceOf(BlockedUrlError)
    log.stop()
    expect(log.urls).toEqual(['https://evil.test/'])
  })

  it('rejects a redirect to another scheme', async () => {
    msw.use(http.get('https://evil.test/ftp', () => HttpResponse.redirect('ftp://evil.test/x', 302)))
    await expect(safeFetch('https://evil.test/ftp')).rejects.toBeInstanceOf(BlockedUrlError)
  })

  it('cuts the body at maxBytes', async () => {
    msw.use(http.get('https://big.test/', () => new HttpResponse('a'.repeat(5000), { headers: { 'Content-Type': 'text/html' } })))
    expect((await safeFetch('https://big.test/', { maxBytes: 1000 })).body).toHaveLength(1000)
    expect((await safeFetch('https://big.test/', { maxBytes: 0 })).body).toBe('')
  })

  it('reads at most about 1 MB by default', async () => {
    msw.use(http.get('https://huge.test/', () => new HttpResponse('b'.repeat(1_500_000))))
    expect((await safeFetch('https://huge.test/')).body).toHaveLength(1_000_000)
  })

  it('stops after the stopAfter marker, in any case', async () => {
    msw.use(
      http.get('https://head.test/', () =>
        new HttpResponse('<html><head><title>T</title></HEAD><body>' + 'x'.repeat(10_000) + '</body></html>', {
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    )
    expect((await safeFetch('https://head.test/', { stopAfter: '</head>' })).body).toBe('<html><head><title>T</title></HEAD>')
  })

  it('decodes a compressed body and caps the decoded size', async () => {
    msw.use(
      http.get(
        'https://gz.test/',
        () => new HttpResponse(gzipSync('z'.repeat(50_000)), { headers: { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' } }),
      ),
    )
    expect((await safeFetch('https://gz.test/', { maxBytes: 20_000 })).body).toBe('z'.repeat(20_000))
  })

  it('requires text/html when asked', async () => {
    msw.use(
      http.get('https://json.test/', () => HttpResponse.json({ a: 1 })),
      http.get('https://html.test/', () => new HttpResponse('<p>ok</p>', { headers: { 'Content-Type': 'Text/HTML; charset=utf-8' } })),
    )
    await expect(safeFetch('https://json.test/', { requireHtml: true })).rejects.toMatchObject({ reason: 'not_html' })
    expect((await safeFetch('https://html.test/', { requireHtml: true })).body).toBe('<p>ok</p>')
  })

  it('with requireOk, fails a non-2xx answer as http_status before the content-type check', async () => {
    msw.use(
      http.get('https://gone.test/', () => new HttpResponse('missing', { status: 404, headers: { 'Content-Type': 'text/plain' } })),
      http.get('https://ok.test/', () => new HttpResponse('<p>ok</p>', { headers: { 'Content-Type': 'text/html' } })),
    )
    await expect(safeFetch('https://gone.test/', { requireOk: true, requireHtml: true })).rejects.toMatchObject({ reason: 'http_status' })
    expect((await safeFetch('https://gone.test/')).status).toBe(404)
    expect((await safeFetch('https://ok.test/', { requireOk: true })).status).toBe(200)
  })

  it('gives up after timeoutMs', async () => {
    msw.use(
      http.get('https://slow.test/', async () => {
        await delay('infinite')
        return new HttpResponse('never')
      }),
    )
    const error = await safeFetch('https://slow.test/', { timeoutMs: 50 }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SafeFetchError)
    expect(error).toMatchObject({ reason: 'timeout' })
  })

  it('reports a network failure as SafeFetchError', async () => {
    msw.use(http.get('https://down.test/', () => HttpResponse.error()))
    await expect(safeFetch('https://down.test/')).rejects.toMatchObject({ name: 'SafeFetchError', reason: 'network' })
  })

  it('refuses a host name that resolves to a loopback address, at connect time', async () => {
    const hit = vi.fn()
    local = createServer((_req, res) => {
      hit()
      res.end('secret')
    })
    await new Promise<void>((resolve) => local!.listen(0, '127.0.0.1', resolve))
    const port = (local.address() as AddressInfo).port
    msw.use(http.all(/^http:\/\/localhost:\d+\//, () => passthrough()))
    await expect(safeFetch(`http://localhost:${port}/`)).rejects.toBeInstanceOf(BlockedUrlError)
    expect(hit).not.toHaveBeenCalled()
  })
})
