// Dev bridge (PLAN M2.6, SPEC §8.7): serves the Vercel-style functions in api/ from the Vite dev server, so
// `npm run dev` and `npm run dev:e2e` have a working /api without `vercel dev`.
//
//   /api/<path>  ->  api/<path>.ts, else api/<dir>/index.ts for the nearest ancestor <dir>, else a JSON 404.
//
// `/api/data/a/b` therefore runs api/data/index.ts with the original URL, which is the shape the router reads
// (api/_data/router.ts). The export named after the request method handles the request (405 + Allow if missing).
// Never served: anything under api/_*/ (helpers, db, tests' support code), api/_test/, and *.test.ts files.
import { existsSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import path from 'node:path'
import { Readable } from 'node:stream'
import { loadEnv, type Plugin, type ViteDevServer } from 'vite'

export const API_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

// A servable name: letters, digits and dashes. No dots (so no `x.test.ts`), no leading underscore, no `..`.
const SERVABLE = /^[A-Za-z0-9][A-Za-z0-9-]*$/
const NEVER_SERVED = new Set(['test'])

function servable(segment: string): boolean {
  return SERVABLE.test(segment) && !NEVER_SERVED.has(segment.toLowerCase())
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

/**
 * Maps the segments after /api/ to a function file inside `apiRoot`, or undefined.
 * Only the segments that name the file or its directories are checked; the rest of the path is the router's.
 */
export function resolveApiFile(apiRoot: string, segments: string[]): string | undefined {
  if (segments.length === 0) return undefined
  const attempts: string[][] = []
  if (segments.every(servable)) attempts.push([...segments.slice(0, -1), `${segments.at(-1)}.ts`])
  for (let k = segments.length; k >= 1; k--) {
    const dirs = segments.slice(0, k)
    if (dirs.every(servable)) attempts.push([...dirs, 'index.ts'])
  }
  for (const parts of attempts) {
    const file = path.join(apiRoot, ...parts)
    if (path.relative(apiRoot, file).startsWith('..')) continue
    if (isFile(file)) return file
  }
  return undefined
}

/**
 * Copies server variables from the env files into process.env, for keys not already set.
 * `VERCEL` is never copied: serverEnv() treats it as "deployed, a remote database is intended", so a `VERCEL=1` in
 * an env file would switch off its refusal of a non-local DATABASE_URL (api/_test/guard.ts). Only the real process
 * environment can say it is on Vercel.
 */
export function loadServerEnv(mode: string, envDir: string, target: NodeJS.ProcessEnv = process.env): void {
  const loaded = loadEnv(mode, envDir, '')
  for (const [key, value] of Object.entries(loaded)) {
    if (key === 'VERCEL') continue
    if (target[key] === undefined) target[key] = value
  }
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Whether a Host header may reach the bridge. The bridge runs before Vite's own host check, and the data router's
 * same-origin test trusts the request URL, which is built from Host. Without this, a DNS-rebinding page (Host and
 * Origin both `evil.test:5173`) would pass it. Allowed: loopback names, IP literals (a rebinding page needs a name),
 * and Vite's `server.allowedHosts` (`true`, or names; a leading dot also matches subdomains).
 */
export function hostAllowed(hostHeader: string | undefined, allowedHosts: true | readonly string[] | undefined): boolean {
  if (!hostHeader) return false
  let hostname: string
  try {
    hostname = new URL(`http://${hostHeader}`).hostname.toLowerCase()
  } catch {
    return false
  }
  if (LOOPBACK_HOSTS.has(hostname)) return true
  if (isIP(hostname.replace(/^[|]$/g, '')) !== 0) return true
  if (allowedHosts === true) return true
  return (allowedHosts ?? []).some((entry) => {
    const allowed = entry.toLowerCase()
    return allowed.startsWith('.') ? hostname === allowed.slice(1) || hostname.endsWith(allowed) : hostname === allowed
  })
}

function sendJson(res: ServerResponse, status: number, code: string, message: string, extra: Record<string, string> = {}) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  for (const [name, value] of Object.entries(extra)) res.setHeader(name, value)
  res.end(JSON.stringify({ error: { code, message } }))
}

function toRequest(req: IncomingMessage): Request {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) for (const item of value) headers.append(name, item)
    else headers.set(name, value)
  }
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const method = req.method ?? 'GET'
  const hasBody = method !== 'GET' && method !== 'HEAD'
  return new Request(url, {
    method,
    headers,
    ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' } : {}),
  } as RequestInit)
}

async function writeResponse(res: ServerResponse, response: Response, headOnly: boolean): Promise<void> {
  res.statusCode = response.status
  if (response.statusText) res.statusMessage = response.statusText
  const cookies = response.headers.getSetCookie()
  for (const [name, value] of response.headers) {
    if (name.toLowerCase() === 'set-cookie') continue
    res.setHeader(name, value)
  }
  if (cookies.length > 0) res.setHeader('Set-Cookie', cookies)
  res.end(headOnly ? undefined : Buffer.from(await response.arrayBuffer()))
}

function logFailure(what: string, error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error
  // ConfigError messages name a variable and never hold a value (api/_lib/env.ts); others may hold SQL, so only the name.
  const detail = name === 'ConfigError' && error instanceof Error ? `: ${error.message}` : ''
  console.error(`[api] ${what} failed (${name})${detail}`)
}

export function apiDevPlugin(options: { apiDir?: string } = {}): Plugin {
  let root = process.cwd()
  let mode = 'development'
  let envDir = root

  return {
    name: 'promptpit-api-dev',
    apply: 'serve',
    configResolved(config) {
      root = config.root
      mode = config.mode
      envDir = typeof config.envDir === 'string' ? config.envDir : config.root
    },
    configureServer(server: ViteDevServer) {
      loadServerEnv(mode, envDir)
      const apiRoot = path.resolve(root, options.apiDir ?? 'api')
      const configured = server.config.server.allowedHosts
      const allowedHosts = configured === true ? true : Array.isArray(configured) ? configured : undefined

      server.middlewares.use(async (req, res, next) => {
        const rawPath = (req.url ?? '').split('?')[0] ?? ''
        if (rawPath !== '/api' && !rawPath.startsWith('/api/')) return next()

        const segments = rawPath.slice('/api/'.length).split('/').filter(Boolean)
        if (!hostAllowed(req.headers.host, allowedHosts)) return sendJson(res, 403, 'forbidden', 'Host not allowed')
        const file = existsSync(apiRoot) ? resolveApiFile(apiRoot, segments) : undefined
        if (!file) return sendJson(res, 404, 'not_found', 'Not found')

        const verb = (req.method ?? 'GET').toUpperCase()
        const moduleUrl = '/' + path.relative(root, file).split(path.sep).join('/')
        try {
          const mod = (await server.ssrLoadModule(moduleUrl)) as Record<string, unknown>
          // HEAD: a HEAD export if there is one, else the GET export (it sees the HEAD request); the body is dropped.
          const handler = mod[verb] ?? (verb === 'HEAD' ? mod.GET : undefined)
          if (typeof handler !== 'function') {
            const exported = API_METHODS.filter((name) => typeof mod[name] === 'function')
            const allow: string[] = typeof mod.GET === 'function' ? ['GET', 'HEAD', ...exported.slice(1)] : [...exported]
            return sendJson(res, 405, 'not_found', 'Method not allowed', { Allow: allow.join(', ') })
          }
          const response = (await handler(toRequest(req))) as Response
          await writeResponse(res, response, verb === 'HEAD')
        } catch (error) {
          if (error instanceof Error) server.ssrFixStacktrace(error)
          logFailure(`${verb} ${rawPath}`, error)
          if (!res.headersSent) sendJson(res, 500, 'server_error', 'Something went wrong')
          else res.end()
        }
      })
    },
  }
}
