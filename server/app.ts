// The production server's request handler (PLAN RD.3, SPEC §8.5, §8.8; design step 1). Plain node:http:
//   /api/data, /api/data/*  ->  the data entry (api/data/index.ts)
//   /api/auth, /api/auth/*  ->  the auth entry (api/auth/index.ts)
//   any other /api*         ->  JSON 404
//   everything else         ->  a file from dist/, else dist/index.html (server/static.ts)
// The handlers get the original URL on the configured origin (BETTER_AUTH_URL), never one built from Host.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { logFailure, sendJson, toRequest, writeResponse } from './adapter.ts'
import { clientIp } from './client-ip.ts'
import { securityHeaders } from './headers.ts'
import { sendText, serveStatic } from './static.ts'

export type HandlerMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type Handlers = Partial<Record<HandlerMethod, (r: Request) => Promise<Response>>>

export interface AppOptions {
  distDir: string
  /** The public origin, read per request (it throws while the configuration is incomplete). */
  origin: () => string
  data: Handlers
  auth: Handlers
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

/** The response with the server's security headers on top of the handler's. */
function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(securityHeaders())) headers.set(name, value)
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

export function createApp(opts: AppOptions): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    // A client that aborts mid-body makes the request stream emit 'error'; unheard, it would stop the process.
    req.on('error', () => {})
    res.on('error', () => {})
    for (const [name, value] of Object.entries(securityHeaders())) res.setHeader(name, value)

    const verb = (req.method ?? 'GET').toUpperCase()
    let target = req.url ?? '/'
    // Only a path (origin-form). An absolute URL or `*` would let the request line pick another origin in toRequest.
    if (!target.startsWith('/')) return sendText(res, 400, 'Bad request')
    // `//host/x` would be read as a host by `new URL`; it is the path /host/x.
    if (target.startsWith('//')) target = target.replace(/^\/+/, '/')
    req.url = target
    const pathname = target.split('?')[0] ?? '/'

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
      const response = await handler(toRequest(req, opts.origin()))
      await writeResponse(res, withSecurityHeaders(response), verb === 'HEAD')
    } catch (error) {
      logFailure(`${verb} ${pathname}`, error)
      if (!res.headersSent && !res.destroyed) sendJson(res, 500, 'server_error', 'Something went wrong')
      else res.destroy()
    }
  }
}
