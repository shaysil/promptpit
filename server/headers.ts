// The one place the production server sets its own response headers (SEC.3, design step 1). They go on every response
// (static files, API answers and errors) and win over a handler's. M9.5 tunes the CSP here: `options` lets a later task
// widen one directive (the S3 bucket origin in `connect-src` for IM.9 (`createApp`), the `wss:` origin for RC.9) without a new policy string.

export interface SecurityHeaderOptions {
  /** Extra `connect-src` sources, after `'self'`. */
  connectSrc?: readonly string[]
  /** Extra `img-src` sources, after the base ones (`'self' https: data: blob:`). */
  imgSrc?: readonly string[]
  /** Send `Strict-Transport-Security`. Only for a server that is reached over https (`serveOverHttps`), never on local http. */
  hsts?: boolean
}

function contentSecurityPolicy(options: SecurityHeaderOptions): string {
  const connectSrc = ["'self'", ...(options.connectSrc ?? [])].join(' ')
  const imgSrc = ["'self'", 'https:', 'data:', 'blob:', ...(options.imgSrc ?? [])].join(' ')
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src ${imgSrc}`,
    "media-src 'self' https: blob:",
    "font-src 'self'",
    `connect-src ${connectSrc}`,
    'frame-src https:',
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/**
 * The `ws:` or `wss:` origin of the live link for a public origin (`https://pp.test` gives `wss://pp.test`), or undefined for a value
 * that is not an http(s) address. `connect-src 'self'` should cover it, but browsers differ on whether 'self' matches the socket
 * scheme, so `createApp` names it (RC ruling 13).
 */
export function socketOrigin(origin: string): string | undefined {
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}`
  } catch {
    return undefined
  }
}

/**
 * Whether the public origin is a real https site, so HSTS may be sent: an `http:` origin (`npm run dev`, `dev:e2e`, `npm start`
 * on localhost) and any local host never get it, because the browser would pin that host to https. Render ends TLS in front of the
 * Node process (it sees plain http), so the configured public origin (`BETTER_AUTH_URL`) is the signal, not the socket.
 */
export function serveOverHttps(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin)
    if (protocol !== 'https:') return false
    return !(hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1' || hostname === '[::1]')
  } catch {
    return false
  }
}

// One year, on the exact host only. No `includeSubDomains` (the app is a single host, and the parent `onrender.com` is not ours) and
// no `preload` (the host is a subdomain of a shared platform domain, and a preload entry is close to permanent).
const HSTS = 'max-age=31536000'

export function securityHeaders(options: SecurityHeaderOptions = {}): Record<string, string> {
  return {
    ...(options.hsts ? { 'Strict-Transport-Security': HSTS } : {}),
    'Content-Security-Policy': contentSecurityPolicy(options),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  }
}
