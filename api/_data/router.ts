// The small router behind `api/data/index.ts` (PLAN M2.6, SPEC §8.5). One entry serves every data route. Server-only.
import { apiError, handle, InvalidInputError, REWRITE_PARAM, sameOrigin } from '../_lib/http.ts'

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export interface RouteCtx {
  request: Request
  /** The request URL without the `__path` rewrite parameter. */
  url: URL
  params: Record<string, string>
}
/** `path` is relative to /api/data, e.g. '/posts/:id/comments'. */
export interface Route {
  method: Method
  path: string
  handler(ctx: RouteCtx): Promise<Response>
}

export const DATA_PREFIX = '/api/data'

/**
 * Where the route path comes from, for a function mounted at `prefix` (`/api/data`, `/api/auth`). Two shapes reach it:
 * - direct: `/api/data/posts/abc` (the production server and the dev bridge). The pathname wins, and a
 *   client-supplied `__path` is ignored.
 * - rewritten: a platform rewrite sends `/api/data/:path*` to `/api/data?__path=:path*`; the pathname is then exactly
 *   `/api/data` and the route path is in `__path`. Still supported and tested, but nothing in production sends it
 *   (the shape of a path-rewriting platform, before the Render server).
 * Returns undefined when the URL is not under `prefix`. `url` is the input without `__path`.
 */
export function resolvePrefixedPath(input: URL, prefix: string): { path: string; url: URL } | undefined {
  const url = new URL(input)
  const rewritten = url.searchParams.getAll(REWRITE_PARAM)
  url.searchParams.delete(REWRITE_PARAM)

  let path: string
  if (url.pathname === prefix && rewritten.length > 0) {
    // searchParams already decoded the value once; encode each segment again so match() decodes it exactly once, as in
    // the direct shape. Several values: the first is the rewrite's.
    path = '/' + rewritten[0]!.split('/').map(encodeURIComponent).join('/')
  } else if (url.pathname === prefix) {
    path = '/'
  } else if (url.pathname.startsWith(prefix + '/')) {
    path = url.pathname.slice(prefix.length)
  } else {
    return undefined
  }
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  return { path, url }
}

/** The data router's view of {@link resolvePrefixedPath}. */
export function resolveRoutePath(input: URL): { path: string; url: URL } | undefined {
  return resolvePrefixedPath(input, DATA_PREFIX)
}

interface Compiled {
  route: Route
  segments: string[]
}

/** Pattern segments. '/' is no segments. */
function split(path: string): string[] {
  const rest = path.startsWith('/') ? path.slice(1) : path
  return rest === '' ? [] : rest.split('/')
}

/**
 * The request's segments, each decoded once. Undefined when one is empty, `.` or `..` (in either URL shape, also when
 * percent-encoded); a malformed escape is a 400.
 */
export function decodeSegments(path: string): string[] | undefined {
  const decoded = split(path).map((segment) => {
    try {
      return decodeURIComponent(segment)
    } catch {
      throw new InvalidInputError('Malformed path')
    }
  })
  return decoded.some((segment) => segment === '' || segment === '.' || segment === '..') ? undefined : decoded
}

function match(segments: string[], pattern: string[]): Record<string, string> | undefined {
  if (segments.length !== pattern.length) return undefined
  const params: Record<string, string> = {}
  for (let i = 0; i < pattern.length; i++) {
    const want = pattern[i]!
    const got = segments[i]!
    if (want.startsWith(':')) params[want.slice(1)] = got
    else if (want !== got) return undefined
  }
  return params
}

/**
 * A `(request) => Response` for every method export. A non-GET request needs a same-origin `Origin` header (403
 * `bad_origin` before any handler runs). Unknown path -> 404 `not_found`; known path, other method -> 405 with `Allow`.
 * Responses without a Cache-Control header get `no-store`.
 */
export function createRouter(
  routes: Route[],
  opts: { allowedOrigins?: () => string[] } = {},
): (request: Request) => Promise<Response> {
  const compiled: Compiled[] = routes.map((route) => ({ route, segments: split(route.path) }))

  const route = handle(async (request) => {
    // HEAD is a GET without a body (the body is dropped below).
    const verb = request.method.toUpperCase()
    const method = verb === 'HEAD' ? 'GET' : verb
    if (method !== 'GET' && !sameOrigin(request, opts.allowedOrigins?.() ?? [])) {
      return apiError('bad_origin', 'Cross-origin requests are not allowed', 403, 'bad_origin')
    }

    const resolved = resolveRoutePath(new URL(request.url))
    if (!resolved) return apiError('not_found', 'Not found', 404)
    const segments = decodeSegments(resolved.path)
    if (!segments) return apiError('not_found', 'Not found', 404)

    const allowed = new Set<string>()
    for (const { route, segments: pattern } of compiled) {
      const params = match(segments, pattern)
      if (!params) continue
      if (route.method !== method) {
        allowed.add(route.method)
        continue
      }
      const response = await route.handler({ request, url: resolved.url, params })
      if (response.headers.has('Cache-Control')) return response
      const headers = new Headers(response.headers)
      headers.set('Cache-Control', 'no-store')
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
    }

    if (allowed.size > 0) {
      const response = apiError('not_found', 'Method not allowed', 405)
      response.headers.set('Allow', [...allowed].sort().join(', '))
      return response
    }
    return apiError('not_found', 'Not found', 404)
  })

  return async (request) => {
    const response = await route(request)
    if (request.method.toUpperCase() !== 'HEAD') return response
    return new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers })
  }
}
