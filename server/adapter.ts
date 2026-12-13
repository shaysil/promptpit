// Node <-> Web adapter (SPEC §8.7), shared by the Vite dev bridge (vite/api-dev-plugin.ts) and the production
// server (server/): IncomingMessage -> Request, Response -> ServerResponse, the JSON error envelope and the
// failure log line. Node built-ins only, so it runs under Node's type stripping.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable, type Duplex } from 'node:stream'

export const API_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

export function sendJson(res: ServerResponse, status: number, code: string, message: string, extra: Record<string, string> = {}) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  for (const [name, value] of Object.entries(extra)) res.setHeader(name, value)
  res.end(JSON.stringify({ error: { code, message } }))
}

/**
 * Builds a Web Request from a Node request. `origin` decides the URL's origin: the dev bridge passes the Host header
 * (as before), the production server passes its configured BETTER_AUTH_URL so a forged Host can't change it. `body` is
 * the stream read for a method with a body (default: `req` itself; the production server passes a size-capped copy).
 */
export function toRequest(req: IncomingMessage, origin: string, body: Readable = req): Request {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) for (const item of value) headers.append(name, item)
    else headers.set(name, value)
  }
  const url = new URL(req.url ?? '/', origin)
  const method = req.method ?? 'GET'
  const hasBody = method !== 'GET' && method !== 'HEAD'
  return new Request(url, {
    method,
    headers,
    ...(hasBody ? { body: Readable.toWeb(body) as ReadableStream<Uint8Array>, duplex: 'half' } : {}),
  } as RequestInit)
}

export async function writeResponse(res: ServerResponse, response: Response, headOnly: boolean): Promise<void> {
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

export function logFailure(what: string, error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error
  // ConfigError messages name a variable and never hold a value (api/_lib/env.ts); others may hold SQL, so only the name.
  const detail = name === 'ConfigError' && error instanceof Error ? `: ${error.message}` : ''
  console.error(`[api] ${what} failed (${name})${detail}`)
}

/**
 * Answers a connection upgrade (`/api/ws`) with a plain HTTP error and closes the connection, for a request that must not
 * become a socket: no session (401), a wrong Origin or a blocked account (403), a failure (500). No body, no detail.
 */
export function refuseUpgrade(socket: Duplex, status: number, text: string): void {
  if (socket.destroyed) return
  socket.on('error', () => {})
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\nCache-Control: no-store\r\n\r\n`, () => socket.destroy())
}
