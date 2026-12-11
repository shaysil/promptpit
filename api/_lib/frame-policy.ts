// Frame policy (SPEC §6.5.5, §8.5): would a browser let our app show this response in an iframe? Only the enforced
// headers count: `Content-Security-Policy` `frame-ancestors` (CSP Level 3 matching) and, when no enforced policy has
// that directive, `X-Frame-Options` (the HTML standard's rules). `Content-Security-Policy-Report-Only` never blocks.
// Server-only, pure.

export interface FramePolicy {
  embeddable: boolean
  reason?: 'x-frame-options' | 'csp-frame-ancestors'
}

interface Origin {
  scheme: string
  host: string
  port: number
}

const DEFAULT_PORT: Record<string, number> = { http: 80, https: 443, ws: 80, wss: 443 }

function parseOrigin(value: string): Origin | undefined {
  try {
    const url = new URL(value)
    const scheme = url.protocol.slice(0, -1)
    return { scheme, host: url.hostname.toLowerCase(), port: url.port ? Number(url.port) : (DEFAULT_PORT[scheme] ?? 0) }
  } catch {
    return undefined
  }
}

/** CSP scheme-part matching: a source scheme also allows its secure upgrade (http -> https, ws -> wss). */
function schemeMatches(source: string, scheme: string): boolean {
  return source === scheme || (source === 'http' && scheme === 'https') || (source === 'ws' && scheme === 'wss')
}

const isHttpScheme = (scheme: string) => scheme === 'http' || scheme === 'https'

const HOST_SOURCE = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*|(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::(\*|\d+))?(\/.*)?$/

/** Does one `frame-ancestors` source expression match the embedder? */
function sourceMatches(expression: string, embedder: Origin, site: Origin | undefined): boolean {
  const token = expression.toLowerCase()
  if (token === '*') return isHttpScheme(embedder.scheme) || (site !== undefined && embedder.scheme === site.scheme)
  if (token === "'self'") {
    return site !== undefined && embedder.scheme === site.scheme && embedder.host === site.host && embedder.port === site.port
  }
  if (token.startsWith("'")) return false // 'none', nonces, hashes and other keywords match nothing here
  const scheme = /^([a-z][a-z0-9+.-]*):$/.exec(token)
  if (scheme) return schemeMatches(scheme[1]!, embedder.scheme)

  const parts = HOST_SOURCE.exec(token)
  if (!parts) return false
  const [, sourceScheme, sourceHost, sourcePort, sourcePath] = parts
  // Without a scheme, the source takes the framed site's scheme (https when unknown).
  if (sourceScheme ? !schemeMatches(sourceScheme, embedder.scheme) : !schemeMatches(site?.scheme ?? 'https', embedder.scheme)) {
    return false
  }
  if (sourceHost!.startsWith('*.')) {
    if (!embedder.host.endsWith(sourceHost!.slice(1))) return false
  } else if (sourceHost === '*') {
    // `scheme://*` matches any host.
  } else if (sourceHost !== embedder.host) {
    return false
  }
  if (sourcePort === undefined) {
    // No port: the embedder must use its scheme's default port (so http://x also matches https://x:443).
    if (embedder.port !== DEFAULT_PORT[embedder.scheme]) return false
  } else if (sourcePort !== '*' && Number(sourcePort) !== embedder.port) {
    return false
  }
  // An ancestor is matched by its origin, whose path is `/`.
  if (sourcePath !== undefined && sourcePath !== '/') return false
  return true
}

/** The source list of each enforced policy's first `frame-ancestors` directive (policies without it are skipped). */
function frameAncestorLists(headers: Headers): string[][] {
  const value = headers.get('content-security-policy')
  if (value === null) return []
  const lists: string[][] = []
  // Several header lines arrive joined with ", "; each comma-separated part is a separate policy.
  for (const policy of value.split(',')) {
    for (const directive of policy.split(';')) {
      const [name, ...sources] = directive.trim().split(/\s+/)
      if (name?.toLowerCase() === 'frame-ancestors') {
        lists.push(sources.filter(Boolean))
        break
      }
    }
  }
  return lists
}

/**
 * Whether `embedderOrigin` may frame a response with these headers. `siteOrigin` is the framed response's own origin,
 * for `'self'` and scheme-less sources; without it, `'self'` matches nothing and a scheme-less source needs https.
 */
export function checkFramePolicy(headers: Headers, embedderOrigin: string, siteOrigin?: string): FramePolicy {
  const embedder = parseOrigin(embedderOrigin)
  const site = siteOrigin === undefined ? undefined : parseOrigin(siteOrigin)

  const lists = frameAncestorLists(headers)
  if (lists.length > 0) {
    // With frame-ancestors present, browsers ignore X-Frame-Options.
    const allowed = embedder !== undefined && lists.every((list) => list.some((source) => sourceMatches(source, embedder, site)))
    return allowed ? { embeddable: true } : { embeddable: false, reason: 'csp-frame-ancestors' }
  }

  const xfo = headers.get('x-frame-options')
  if (xfo !== null) {
    const values = new Set(
      xfo
        .split(',')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean),
    )
    const forbids = values.has('deny') || values.has('sameorigin')
    // HTML: several distinct values that include deny, sameorigin or allowall block framing.
    if (forbids || (values.size > 1 && values.has('allowall'))) return { embeddable: false, reason: 'x-frame-options' }
  }
  return { embeddable: true }
}
