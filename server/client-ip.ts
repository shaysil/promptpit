// The client address for the sign-in rate limits (design step 1). Render's proxy appends the address it saw to
// X-Forwarded-For, so the rightmost entry is the only one a client can't choose. X-Real-IP and X-Vercel-Forwarded-For
// come from the client here and are never read.
import type { IncomingMessage } from 'node:http'

export function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for']
  const joined = Array.isArray(forwarded) ? forwarded.join(',') : forwarded
  const last = joined?.split(',').at(-1)?.trim()
  if (last) return last
  return req.socket.remoteAddress || 'unknown'
}
