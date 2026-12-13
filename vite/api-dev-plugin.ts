// Dev bridge (PLAN M2.6, SPEC §8.7): serves the handlers in api/ from the Vite dev server, so
// `npm run dev` and `npm run dev:e2e` have a working /api. Production uses server/ instead (the same adapter).
//
//   /api/<path>  ->  api/<path>.ts, else api/<dir>/index.ts for the nearest ancestor <dir>, else a JSON 404.
//
// `/api/data/a/b` therefore runs api/data/index.ts with the original URL, which is the shape the router reads
// (api/_data/router.ts). The export named after the request method handles the request (405 + Allow if missing).
// The live link: a connection upgrade for `/api/ws` (and only that path) goes to server/realtime.ts, with the Origin `http://<Host>`
// (the same check as production, against the origin the page was served from). The module is loaded with `ssrLoadModule`, like the
// handlers; the hub is a `globalThis` singleton, so both copies of it reach the same sockets (RC ruling 14). Vite's own HMR upgrade
// and every other path are left alone.
// Never served: anything under api/_*/ (helpers, db, tests' support code), api/_test/, and *.test.ts files.
import { existsSync, statSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { isIP } from 'node:net'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { loadEnv, type Plugin, type ViteDevServer } from 'vite'
import { API_METHODS, logFailure, refuseUpgrade, sendJson, toRequest, writeResponse } from '../server/adapter.ts'

export { API_METHODS }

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
 * `VERCEL` and `RENDER` are never copied: serverEnv() treats either as "deployed, a remote database is intended", so
 * `VERCEL=1` or `RENDER=true` in an env file would switch off its refusal of a non-local DATABASE_URL and turn on
 * production mode (api/_test/guard.ts). Only the real process environment can say it is deployed.
 */
export function loadServerEnv(mode: string, envDir: string, target: NodeJS.ProcessEnv = process.env): void {
  const loaded = loadEnv(mode, envDir, '')
  for (const [key, value] of Object.entries(loaded)) {
    if (key === 'VERCEL' || key === 'RENDER') continue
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

/** The path of the live link (`SOCKET_PATH` in server/realtime.ts, which this file does not import: it is loaded on demand). */
const SOCKET_PATH = '/api/ws'
const REALTIME_MODULE = '/server/realtime.ts'

type UpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => boolean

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

      // Only the path /api/ws is taken; Vite's HMR socket (`sec-websocket-protocol: vite-hmr`) and any other upgrade pass untouched.
      server.httpServer?.on('upgrade', (req, socket, head) => {
        if ((req.url ?? '').split('?')[0] !== SOCKET_PATH) return
        if (!hostAllowed(req.headers.host, allowedHosts)) return refuseUpgrade(socket, 403, 'Forbidden')
        const origin = `http://${req.headers.host}`
        server
          .ssrLoadModule(REALTIME_MODULE)
          .then((mod) => {
            const make = mod.realtimeFromEnv as ((origin: () => string) => UpgradeHandler) | undefined
            if (typeof make !== 'function' || !make(() => origin)(req, socket, head)) refuseUpgrade(socket, 404, 'Not Found')
          })
          .catch((error: unknown) => {
            if (error instanceof Error) server.ssrFixStacktrace(error)
            logFailure(`UPGRADE ${SOCKET_PATH}`, error)
            refuseUpgrade(socket, 500, 'Internal Server Error')
          })
      })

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
          const response = (await handler(toRequest(req, `http://${req.headers.host ?? 'localhost'}`))) as Response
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
