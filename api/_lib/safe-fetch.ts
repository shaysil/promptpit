// Safe fetch (SPEC §8.5): the one way the server fetches a URL that a member supplied (embed check, link preview, Pages
// confirmation). Server-only. The guards, in order:
// - http and https only; a literal IP must be public before anything connects;
// - a host name is resolved by `createValidatingLookup` at connect time, so the address checked is the address used
//   (no DNS-rebinding window between a check and the connection);
// - redirects are followed by hand, at most `maxRedirects`, and every Location goes through the same checks;
// - one deadline (`timeoutMs`) for the whole chain, and at most `maxBytes` of decoded body is read;
// - no cookies, credentials or client headers are ever sent, and none are kept between hops.
// node:http/https (not global fetch) because only they take a custom `lookup`. They are called through the module
// objects so that msw/node's interceptor sees them in tests.
import dns, { type LookupAddress } from 'node:dns'
import http, { type IncomingMessage } from 'node:http'
import https from 'node:https'
import { isIP, type LookupFunction } from 'node:net'
import type { Readable } from 'node:stream'
import zlib from 'node:zlib'

/** The URL is not http(s), or it points (directly, after DNS or after a redirect) at a non-public address. */
export class BlockedUrlError extends Error {
  constructor(message = 'This address is not allowed') {
    super(message)
    this.name = 'BlockedUrlError'
  }
}

export type SafeFetchFailure = 'timeout' | 'too_many_redirects' | 'http_status' | 'not_html' | 'network'

/** The fetch was allowed but did not give a usable answer. The message never holds the URL. */
export class SafeFetchError extends Error {
  readonly reason: SafeFetchFailure
  constructor(reason: SafeFetchFailure, options?: { cause?: unknown }) {
    super(`Fetch failed: ${reason}`, options)
    this.name = 'SafeFetchError'
    this.reason = reason
  }
}

// ---- Addresses ---------------------------------------------------------------------------------------------------

function ipv4Octets(ip: string): number[] | undefined {
  if (isIP(ip) !== 4) return undefined
  return ip.split('.').map(Number)
}

/** IPv4 ranges that are not globally reachable (IANA special-purpose registry), as [first octets, prefix length]. */
const IPV4_BLOCKED: readonly [number, number, number, number, number][] = [
  [0, 0, 0, 0, 8], // "this network"
  [10, 0, 0, 0, 8], // private
  [100, 64, 0, 0, 10], // carrier-grade NAT (also Alibaba's metadata 100.100.100.200)
  [127, 0, 0, 0, 8], // loopback
  [169, 254, 0, 0, 16], // link-local, cloud metadata 169.254.169.254
  [172, 16, 0, 0, 12], // private
  [192, 0, 0, 0, 24], // IETF protocol assignments
  [192, 0, 2, 0, 24], // documentation
  [192, 88, 99, 0, 24], // 6to4 relay anycast
  [192, 168, 0, 0, 16], // private
  [198, 18, 0, 0, 15], // benchmarking
  [198, 51, 100, 0, 24], // documentation
  [203, 0, 113, 0, 24], // documentation
  [224, 0, 0, 0, 4], // multicast
  [240, 0, 0, 0, 4], // reserved, broadcast
]

function ipv4ToInt(octets: readonly number[]): number {
  return ((octets[0]! << 24) | (octets[1]! << 16) | (octets[2]! << 8) | octets[3]!) >>> 0
}

function isPublicIpv4(octets: readonly number[]): boolean {
  const value = ipv4ToInt(octets)
  return !IPV4_BLOCKED.some(([a, b, c, d, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
    return (value & mask) >>> 0 === (ipv4ToInt([a, b, c, d]) & mask) >>> 0
  })
}

/** Eight 16-bit groups, or undefined when `ip` is not IPv6. A zone id (`%eth0`) is dropped. */
function ipv6Groups(ip: string): number[] | undefined {
  const bare = ip.split('%')[0]!
  if (isIP(bare) !== 6) return undefined
  let text = bare
  // An embedded dotted quad (::ffff:1.2.3.4) becomes two hex groups.
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text)
  if (dotted) {
    const o = dotted[1]!.split('.').map(Number)
    text = text.slice(0, dotted.index) + `${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`
  }
  const [head, tail] = text.includes('::') ? text.split('::') : [text, undefined]
  const parse = (part: string | undefined) => (part ? part.split(':').map((g) => parseInt(g, 16)) : [])
  const front = parse(head)
  const back = parse(tail)
  const fill = tail === undefined ? [] : new Array<number>(8 - front.length - back.length).fill(0)
  const groups = [...front, ...fill, ...back]
  return groups.length === 8 ? groups : undefined
}

const embeddedIpv4 = (high: number, low: number): number[] => [high >> 8, high & 0xff, low >> 8, low & 0xff]

function isPublicIpv6(g: readonly number[]): boolean {
  // ::/64 holds the unspecified and loopback addresses, IPv4-compatible and IPv4-translated forms. Only IPv4-mapped
  // (::ffff:a.b.c.d) is let through, judged by its IPv4 address.
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0) {
    return g[4] === 0 && g[5] === 0xffff && isPublicIpv4(embeddedIpv4(g[6]!, g[7]!))
  }
  // NAT64 well-known prefix 64:ff9b::/96 reaches the embedded IPv4 address; the local-use 64:ff9b:1::/48 is private.
  if (g[0] === 0x64 && g[1] === 0xff9b) {
    return g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && isPublicIpv4(embeddedIpv4(g[6]!, g[7]!))
  }
  // Only global unicast 2000::/3 is public; that excludes ULA fc00::/7, link-local fe80::/10, multicast ff00::/8,
  // discard 100::/64 and everything unassigned.
  if ((g[0]! & 0xe000) !== 0x2000) return false
  if (g[0] === 0x2001 && g[1]! < 0x200) return false // IETF protocol assignments 2001::/23 (Teredo, ORCHID, ...)
  if (g[0] === 0x2001 && g[1] === 0xdb8) return false // documentation
  if (g[0] === 0x3fff && g[1]! < 0x1000) return false // documentation 3fff::/20
  if (g[0] === 0x2002) return isPublicIpv4(embeddedIpv4(g[1]!, g[2]!)) // 6to4 carries an IPv4 address
  return true
}

/** True only for a globally reachable unicast IPv4 or IPv6 address. Anything else (or not an IP at all) is false. */
export function isPublicAddress(ip: string): boolean {
  const v4 = ipv4Octets(ip)
  if (v4) return isPublicIpv4(v4)
  const v6 = ipv6Groups(ip)
  return v6 ? isPublicIpv6(v6) : false
}

// ---- DNS ---------------------------------------------------------------------------------------------------------

type DnsLookup = typeof dns.lookup

/**
 * A `lookup` for node:net that resolves with `resolve` (default `dns.lookup`) and fails with BlockedUrlError when any
 * resolved address is not public. Handles both shapes Node asks for (`all: true` and a single address).
 */
export function createValidatingLookup(resolve: DnsLookup = dns.lookup): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, options, (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => {
      if (error) return callback(error, '', 0)
      const all = Array.isArray(address) ? address : [{ address, family: family ?? 0 }]
      if (all.length === 0 || all.some((entry) => !isPublicAddress(entry.address))) {
        return callback(new BlockedUrlError(), '', 0)
      }
      if (Array.isArray(address)) return callback(null, address)
      return callback(null, address, family ?? 0)
    })
  }
}

const validatingLookup = createValidatingLookup()

// ---- Fetch -------------------------------------------------------------------------------------------------------

export interface SafeFetchOptions {
  /** Redirects followed before giving up (default 3). */
  maxRedirects?: number
  /** One deadline for the whole chain, in ms (default 5000). */
  timeoutMs?: number
  /** Decoded body bytes read at most (default 1,000,000); the rest is not downloaded. */
  maxBytes?: number
  /** Stop reading after this marker (case-insensitive), e.g. `</head>`; the body ends with it. */
  stopAfter?: string
  /** Fail with SafeFetchError('http_status') unless the final status is 2xx (checked before `requireHtml`). */
  requireOk?: boolean
  /** Fail with SafeFetchError('not_html') unless the final response is `text/html`. */
  requireHtml?: boolean
}

export interface SafeFetchResult {
  finalUrl: string
  status: number
  headers: Headers
  body: string
}

const REDIRECTS = new Set([301, 302, 303, 307, 308])

/** Parses and checks one hop's URL; throws BlockedUrlError for a bad scheme or a non-public literal IP. */
function checkUrl(raw: string, base?: URL): URL {
  let url: URL
  try {
    url = new URL(raw, base)
  } catch {
    throw new BlockedUrlError('Not a valid address')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BlockedUrlError('Only http and https addresses are allowed')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) !== 0 && !isPublicAddress(host)) throw new BlockedUrlError()
  return url
}

function toHeaders(response: IncomingMessage): Headers {
  const headers = new Headers()
  const raw = response.rawHeaders
  for (let i = 0; i + 1 < raw.length; i += 2) {
    try {
      headers.append(raw[i]!, raw[i + 1]!)
    } catch {
      // A header value that the Headers class refuses is dropped.
    }
  }
  return headers
}

function decoderFor(encoding: string | undefined): zlib.Gunzip | zlib.Inflate | zlib.BrotliDecompress | undefined {
  switch (encoding?.trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return zlib.createGunzip()
    case 'deflate':
      return zlib.createInflate()
    case 'br':
      return zlib.createBrotliDecompress()
    default:
      return undefined
  }
}

function charsetOf(contentType: string | null): string {
  const match = /;\s*charset\s*=\s*"?([^";\s]+)/i.exec(contentType ?? '')
  return match?.[1] ?? 'utf-8'
}

function decodeText(bytes: Buffer, contentType: string | null): string {
  try {
    return new TextDecoder(charsetOf(contentType)).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

export async function safeFetch(url: string, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const maxRedirects = opts.maxRedirects ?? 3
  const timeoutMs = opts.timeoutMs ?? 5000
  const maxBytes = opts.maxBytes ?? 1_000_000

  let current = checkUrl(url)
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), timeoutMs)
  try {
    for (let redirects = 0; ; redirects++) {
      const response = await requestOnce(current, deadline.signal)
      const status = response.statusCode ?? 0
      const location = response.headers.location
      if (REDIRECTS.has(status) && location) {
        response.destroy()
        if (redirects >= maxRedirects) throw new SafeFetchError('too_many_redirects')
        current = checkUrl(location, current)
        continue
      }
      if (opts.requireOk && (status < 200 || status > 299)) {
        response.destroy()
        throw new SafeFetchError('http_status')
      }
      const headers = toHeaders(response)
      if (opts.requireHtml && !/^\s*text\/html\s*(;|$)/i.test(headers.get('content-type') ?? '')) {
        response.destroy()
        throw new SafeFetchError('not_html')
      }
      const bytes = await readBody(response, maxBytes, opts.stopAfter, deadline.signal)
      return { finalUrl: current.href, status, headers, body: decodeText(bytes, headers.get('content-type')) }
    }
  } catch (error) {
    if (error instanceof BlockedUrlError || error instanceof SafeFetchError) throw error
    if (deadline.signal.aborted) throw new SafeFetchError('timeout', { cause: error })
    throw new SafeFetchError('network', { cause: error })
  } finally {
    clearTimeout(timer)
  }
}

/** One GET with no client headers, a fresh connection and the validating lookup. Resolves at the response head. */
function requestOnce(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new SafeFetchError('timeout'))
    const transport = url.protocol === 'https:' ? https : http
    const request = transport.request({
      protocol: url.protocol,
      hostname: url.hostname.replace(/^\[|\]$/g, ''),
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      headers: {
        'User-Agent': 'PromptPit-LinkCheck/1.0',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Encoding': 'identity',
      },
      lookup: validatingLookup,
      agent: false,
    })
    const onAbort = () => request.destroy(new SafeFetchError('timeout'))
    signal.addEventListener('abort', onAbort, { once: true })
    request.on('response', (response) => {
      signal.removeEventListener('abort', onAbort)
      resolve(response)
    })
    request.on('error', (error) => {
      signal.removeEventListener('abort', onAbort)
      reject(error)
    })
    request.end()
  })
}

/** Reads at most `maxBytes` decoded bytes, stopping early after `stopAfter`; the rest of the response is dropped. */
function readBody(response: IncomingMessage, maxBytes: number, stopAfter: string | undefined, signal: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const decoder = decoderFor(response.headers['content-encoding'])
    const source: Readable = decoder ? response.pipe(decoder) : response
    const marker = stopAfter?.toLowerCase()
    const chunks: Buffer[] = []
    let total = 0
    let seenText = ''
    let settled = false

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort)
      response.destroy()
      decoder?.destroy()
    }
    const finish = (length = total) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(Buffer.concat(chunks).subarray(0, length))
    }
    const fail = (error: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const onAbort = () => fail(new SafeFetchError('timeout'))
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    if (maxBytes <= 0) return finish(0)

    source.on('data', (chunk: Buffer) => {
      if (settled) return
      const take = chunk.subarray(0, maxBytes - total)
      chunks.push(take)
      total += take.length
      if (marker) {
        const from = Math.max(0, seenText.length - marker.length + 1)
        // latin1 keeps one character per byte, so a text index is a byte index.
        seenText += take.toString('latin1').toLowerCase()
        const at = seenText.indexOf(marker, from)
        if (at !== -1) return finish(at + marker.length)
      }
      if (total >= maxBytes) finish()
    })
    source.on('end', () => finish())
    source.on('error', fail)
    response.on('error', fail)
    // A connection closed before the end of the body. (After a complete body, a decoder may still be flushing.)
    response.on('close', () => {
      if (!response.complete) fail(new SafeFetchError('network'))
    })
  })
}
