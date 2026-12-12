// The one place the production server sets its own response headers (SEC.3, design step 1). They go on every response
// (static files, API answers and errors) and win over a handler's. M9.5 tunes the CSP here: `options` lets a later task
// widen one directive (the S3 bucket origin in `connect-src` for IM.9 (`createApp`), `wss:` for RC.9) without a new policy string.

export interface SecurityHeaderOptions {
  /** Extra `connect-src` sources, after `'self'`. */
  connectSrc?: readonly string[]
  /** Extra `img-src` sources, after the base ones (`'self' https: data: blob:`). */
  imgSrc?: readonly string[]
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

export function securityHeaders(options: SecurityHeaderOptions = {}): Record<string, string> {
  return {
    'Content-Security-Policy': contentSecurityPolicy(options),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  }
}
