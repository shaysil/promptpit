// The production server's request handler (PLAN RD.3, SPEC §8.5, §8.8; design step 1). Plain node:http:
//   /api/data, /api/data/*  ->  the data entry (api/data/index.ts)
//   /api/auth, /api/auth/*  ->  the auth entry (api/auth/index.ts)
//   any other /api*         ->  JSON 404
//   everything else         ->  a file from dist/, else dist/index.html (server/static.ts)
// The handlers get the original URL on the configured origin (BETTER_AUTH_URL), never one built from Host.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Transform } from 'node:stream'
import { MEDIA_UPLOAD_BODY_LIMIT } from '../shared/rules/media.ts'
import { blobBrowserOrigin } from '../api/_lib/blob-store.ts'
import { serverEnv } from '../api/_lib/env.ts'
import { logFailure, sendJson, toRequest, writeResponse } from './adapter.ts'
import { clientIp } from './client-ip.ts'
import { securityHeaders, serveOverHttps, socketOrigin } from './headers.ts'
import { sendText, serveStatic } from './static.ts'

export type HandlerMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type Handlers = Partial<Record<HandlerMethod, (r: Request) => Promise<Response>>>

export interface AppOptions {
  distDir: string
  /** The public origin, read per request (it throws while the configuration is incomplete). */
  origin: () => string
  data: Handlers
  auth: Handlers
  /**
   * The bucket origin the browser POSTs uploads to, for `connect-src` (IM.9). Default: `blobBrowserOrigin(serverEnv())`,
   * read per request; an incomplete configuration gives none (the entries report it).
   */
  blobOrigin?: () => string | undefined
}

const METHOD_ORDER: readonly HandlerMethod[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']

function apiEntry(pathname: string): 'data' | 'auth' | 'unknown' | undefined {
  if (pathname === '/api/data' || pathname.startsWith('/api/data/')) return 'data'
  if (pathname === '/api/auth' || pathname.startsWith('/api/auth/')) return 'auth'
  if (pathname.startsWith('/api')) return 'unknown'
  return undefined
}

function allowHeader(handlers: Handlers): string {
  return METHOD_ORDER.filter((method) => handlers[method] || (method === 'HEAD' && handlers.GET)).join(', ')
}

const envBlobOrigin = (): string | undefined => {
  try {
    return blobBrowserOrigin(serverEnv())
  } catch {
    return undefined
  }
}

/** The response with the server's security headers on top of the handler's. */
function withSecurityHeaders(response: Response, own: Record<string, string>): Response {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(own)) headers.set(name, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/**
 * The rate-limit IP comes from the proxy (`clientIp`), so a client can't pick its own bucket: its own X-Real-IP and
 * X-Vercel-Forwarded-For (both trusted by api/_auth/auth.ts) are dropped first.
 */
function setClientIp(req: IncomingMessage): void {
  const ip = clientIp(req)
  delete req.headers['x-real-ip']
  delete req.headers['x-vercel-forwarded-for']
  req.headers['x-real-ip'] = ip
}

/**
 * The largest request body the server reads (1 MiB). The data routes cap their own JSON at 200 kB (`parseBody`), but
 * Better Auth reads its bodies with no limit, and no platform caps them on Render, so one large or endless POST would
 * fill the 512 MB instance.
 */
export const MAX_BODY_BYTES = 1_048_576

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request body too large')
    this.name = 'PayloadTooLargeError'
  }
}

function sendTooLarge(res: ServerResponse, extra: Record<string, string> = {}): void {
  sendJson(res, 413, 'payload_too_large', 'Request body too large', extra)
}

/** The uploads of the database image store (`BLOB_STORE=db`, IM.24): the one POST that carries a file, so it has the cap of an image, not of JSON. */
const BLOB_UPLOAD_PATH = /^\/api\/data\/media\/blob\/uploads\/[^/]+$/

/** The largest body of this request: an image upload may be as large as the largest image, anything else {@link MAX_BODY_BYTES}. */
export function bodyLimit(verb: string, pathname: string): number {
  return verb === 'POST' && BLOB_UPLOAD_PATH.test(pathname) ? MEDIA_UPLOAD_BODY_LIMIT : MAX_BODY_BYTES
}

/** True when the request declares a Content-Length over `limit`. */
function declaredTooLarge(req: IncomingMessage, limit: number): boolean {
  const declared = Number(req.headers['content-length'])
  return Number.isFinite(declared) && declared > limit
}

/**
 * A copy of the request body that fails past `limit` (for a chunked body, which declares no length).
 * Past the cap the rest of the body is read and dropped, never kept, so the answer (413) can still be sent.
 * `overflowed()` tells whether that happened. A client abort ends the copy with an error, so a reader never waits.
 */
function cappedBody(req: IncomingMessage, res: ServerResponse, limit: number): { body: Transform; overflowed: () => boolean } {
  let seen = 0
  let overflowed = false
  const body = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      seen += chunk.length
      if (seen <= limit) return callback(null, chunk)
      overflowed = true
      req.unpipe(body)
      req.resume()
      if (res.headersSent) res.destroy()
      callback(new PayloadTooLargeError())
    },
  })
  body.on('error', () => {})
  req.on('error', (error) => body.destroy(error))
  req.on('close', () => {
    if (!req.complete && !body.destroyed) body.destroy(new Error('Request aborted'))
  })
  req.pipe(body)
  return { body, overflowed: () => overflowed }
}

export function createApp(opts: AppOptions): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const blobOrigin = opts.blobOrigin ?? envBlobOrigin
  const ownHeaders = (): Record<string, string> => {
    const bucket = blobOrigin()
    // The live link (RC.9): the public origin with the socket scheme, read on every response. In production `opts.origin` stops the
    // process on an incomplete configuration (server/index.ts), so the first request exits and never gets here; a caller whose
    // `origin` throws instead (tests) gets no socket origin and the entries report the problem.
    let live: string | undefined
    let hsts = false
    try {
      const origin = opts.origin()
      live = socketOrigin(origin)
      hsts = serveOverHttps(origin)
    } catch {
      live = undefined
    }
    const connectSrc = [...(bucket ? [bucket] : []), ...(live ? [live] : [])]
    return securityHeaders({ ...(connectSrc.length > 0 ? { connectSrc } : {}), ...(hsts ? { hsts } : {}) })
  }
  return async (req, res) => {
    // A client that aborts mid-body makes the request stream emit 'error'; unheard, it would stop the process.
    req.on('error', () => {})
    res.on('error', () => {})
    const own = ownHeaders()
    for (const [name, value] of Object.entries(own)) res.setHeader(name, value)

    const verb = (req.method ?? 'GET').toUpperCase()
    let target = req.url ?? '/'
    // Only a path (origin-form). An absolute URL or `*` would let the request line pick another origin in toRequest.
    if (!target.startsWith('/')) return sendText(res, 400, 'Bad request')
    // `//host/x` would be read as a host by `new URL`; it is the path /host/x.
    if (target.startsWith('//')) target = target.replace(/^\/+/, '/')
    req.url = target
    const pathname = target.split('?')[0] ?? '/'

    let overflowed = () => false
    try {
      setClientIp(req)
      const entry = apiEntry(pathname)
      if (entry === undefined) {
        if (!(await serveStatic(opts.distDir, pathname, verb, res))) sendText(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' })
        return
      }
      if (entry === 'unknown') return sendJson(res, 404, 'not_found', 'Not found')

      const handlers = opts[entry]
      const handler = handlers[verb as HandlerMethod] ?? (verb === 'HEAD' ? handlers.GET : undefined)
      if (!handler) return sendJson(res, 405, 'not_found', 'Method not allowed', { Allow: allowHeader(handlers) })
      // Over the cap by its own account: answered before any of it is read, and the connection is not reused.
      const limit = bodyLimit(verb, pathname)
      if (declaredTooLarge(req, limit)) return sendTooLarge(res, { Connection: 'close' })
      const origin = opts.origin()
      const capped = verb === 'GET' || verb === 'HEAD' ? undefined : cappedBody(req, res, limit)
      if (capped) overflowed = capped.overflowed
      const response = await handler(toRequest(req, origin, capped?.body))
      if (overflowed()) {
        // Whatever the handler made of the failed read, the answer is 413.
        await response.body?.cancel().catch(() => {})
        return sendTooLarge(res)
      }
      await writeResponse(res, withSecurityHeaders(response, own), verb === 'HEAD')
    } catch (error) {
      if (overflowed()) {
        if (!res.headersSent && !res.destroyed) sendTooLarge(res)
        else res.destroy()
        return
      }
      logFailure(`${verb} ${pathname}`, error)
      if (!res.headersSent && !res.destroyed) sendJson(res, 500, 'server_error', 'Something went wrong')
      else res.destroy()
    }
  }
}
