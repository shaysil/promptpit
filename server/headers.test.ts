// The headers of SEC.3 (SPEC §8.5 "Our own response headers"): a CSP for the app and the usual hardening headers. What
// the policy allows is what the app loads: its own scripts, styles and self-hosted fonts; images, video and framed
// previews from any https site (link previews, the code and live viewers, YouTube and Vimeo); requests to its own origin
// only. (Until RD.4 the same assertions read a JSON config file instead of this function.)
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { securityHeaders, serveOverHttps, socketOrigin } from './headers.ts'

/** `default-src 'self'; img-src 'self' https:` into { 'default-src': ["'self'"], 'img-src': ["'self'", 'https:'] }. */
function parseCsp(value: string): Record<string, string[]> {
  const policy: Record<string, string[]> = {}
  for (const part of value.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/)
    if (name) policy[name.toLowerCase()] = sources
  }
  return policy
}

describe('securityHeaders', () => {
  it('is exactly the SEC.3 set', () => {
    expect(securityHeaders()).toEqual({
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; font-src 'self'; connect-src 'self'; frame-src https:; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    })
  })

  it('returns a fresh object each time', () => {
    const first = securityHeaders()
    first['X-Frame-Options'] = 'ALLOWALL'
    expect(securityHeaders()['X-Frame-Options']).toBe('DENY')
  })
})

describe('securityHeaders options', () => {
  it('adds extra connect-src origins (an S3 bucket, wss:) only when asked, and leaves the default alone', () => {
    const extended = securityHeaders({ connectSrc: ['https://b.s3.eu-west-1.amazonaws.com', 'wss:'] })
    expect(parseCsp(extended['Content-Security-Policy'] ?? '')['connect-src']).toEqual([
      "'self'",
      'https://b.s3.eu-west-1.amazonaws.com',
      'wss:',
    ])
    expect(parseCsp(securityHeaders()['Content-Security-Policy'] ?? '')['connect-src']).toEqual(["'self'"])
  })

  it('puts the bucket origin in connect-src when passed and keeps connect-src at self alone otherwise (IM.9)', () => {
    const bucket = 'https://promptpit-k7q2x.s3.eu-north-1.amazonaws.com'
    expect(parseCsp(securityHeaders({ connectSrc: [bucket] })['Content-Security-Policy'] ?? '')['connect-src']).toEqual(["'self'", bucket])
    expect(parseCsp(securityHeaders({})['Content-Security-Policy'] ?? '')['connect-src']).toEqual(["'self'"])
    expect(parseCsp(securityHeaders({ connectSrc: [] })['Content-Security-Policy'] ?? '')['connect-src']).toEqual(["'self'"])
  })

  it('adds extra img-src sources only when asked', () => {
    expect(parseCsp(securityHeaders({ imgSrc: ['https://x.test'] })['Content-Security-Policy'] ?? '')['img-src']).toEqual([
      "'self'",
      'https:',
      'data:',
      'blob:',
      'https://x.test',
    ])
    expect(parseCsp(securityHeaders()['Content-Security-Policy'] ?? '')['img-src']).toEqual(["'self'", 'https:', 'data:', 'blob:'])
  })
})

describe('Content-Security-Policy', () => {
  const csp = parseCsp(securityHeaders()['Content-Security-Policy'] ?? '')

  it('is there', () => {
    expect(Object.keys(csp).length).toBeGreaterThan(0)
  })

  it('cannot be framed, and has no plugins, no other base address and no foreign form target', () => {
    expect(csp['frame-ancestors']).toEqual(["'none'"])
    expect(csp['object-src']).toEqual(["'none'"])
    expect(csp['base-uri']).toEqual(["'self'"])
    expect(csp['form-action']).toEqual(["'self'"])
  })

  it('runs only its own scripts: no inline script, no eval', () => {
    expect(csp['default-src']).toEqual(["'self'"])
    expect(csp['script-src']).toEqual(["'self'"])
    for (const [directive, sources] of Object.entries(csp)) {
      expect(sources, directive).not.toContain("'unsafe-eval'")
      expect(sources, directive).not.toContain("'wasm-unsafe-eval'")
      if (directive.startsWith('script-src')) expect(sources, directive).not.toContain("'unsafe-inline'")
    }
  })

  it('sends requests to its own origin only, so OAuth is a top-level navigation and nothing else leaves', () => {
    expect(csp['connect-src']).toEqual(["'self'"])
  })

  it('loads workers and the manifest from itself only', () => {
    expect(csp['worker-src']).toEqual(["'self'"])
    expect(csp['manifest-src']).toEqual(["'self'"])
  })

  it('loads fonts and styles from itself (the fonts are self-hosted)', () => {
    expect(csp['font-src']).toEqual(["'self'"])
    expect(csp['style-src']).toContain("'self'")
  })

  it('shows images, video and framed pages from any https site (SPEC §8.5)', () => {
    expect(csp['img-src']).toEqual(expect.arrayContaining(["'self'", 'https:', 'data:', 'blob:']))
    expect(csp['media-src']).toEqual(expect.arrayContaining(['https:', 'blob:']))
    expect(csp['frame-src']).toEqual(['https:'])
  })

  it('never allows a plain http address or every address', () => {
    for (const [directive, sources] of Object.entries(csp)) {
      expect(sources, directive).not.toContain('*')
      expect(sources, directive).not.toContain('http:')
    }
  })
})

describe('index.html', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

  it("has no inline script, which script-src 'self' would block", () => {
    const scripts = html.match(/<script\b[^>]*>/gi) ?? []
    expect(scripts.length).toBeGreaterThan(0)
    for (const tag of scripts) expect(tag, tag).toMatch(/\bsrc=/)
    expect(html).not.toMatch(/<script\b[^>]*>[^<\s]/i)
    expect(html).not.toMatch(/\son[a-z]+\s*=/i)
  })
})

describe('socketOrigin (RC.9)', () => {
  it('turns the public origin into its socket origin, keeping the port and dropping the path', () => {
    expect(socketOrigin('https://pp.test')).toBe('wss://pp.test')
    expect(socketOrigin('https://pp.test/')).toBe('wss://pp.test')
    expect(socketOrigin('https://pp.test:8443/app?x=1')).toBe('wss://pp.test:8443')
    expect(socketOrigin('http://localhost:3000')).toBe('ws://localhost:3000')
  })

  it('answers undefined for anything that is not an http(s) address', () => {
    for (const bad of ['', 'pp.test', 'ftp://pp.test', 'javascript:alert(1)', 'wss://pp.test', 'not a url']) expect(socketOrigin(bad), bad).toBeUndefined()
  })
})

describe('Strict-Transport-Security', () => {
  it('is absent by default, so local http never pins localhost', () => {
    expect(securityHeaders()['Strict-Transport-Security']).toBeUndefined()
    expect(securityHeaders({ hsts: false })['Strict-Transport-Security']).toBeUndefined()
  })

  it('is one year, with no includeSubDomains and no preload, when asked', () => {
    expect(securityHeaders({ hsts: true })['Strict-Transport-Security']).toBe('max-age=31536000')
  })

  it('changes nothing else in the set', () => {
    const { 'Strict-Transport-Security': _hsts, ...rest } = securityHeaders({ hsts: true })
    expect(rest).toEqual(securityHeaders())
  })
})

describe('serveOverHttps', () => {
  it('is true for a public https origin', () => {
    expect(serveOverHttps('https://promptpit.onrender.com')).toBe(true)
    expect(serveOverHttps('https://pp.test:8443/app')).toBe(true)
  })

  it('is false for http, for local hosts and for anything that is not an address', () => {
    for (const origin of ['http://promptpit.onrender.com', 'http://localhost:3000', 'https://localhost:3000', 'https://127.0.0.1', 'https://[::1]:3000', 'https://app.localhost', '', 'not a url', 'ftp://pp.test'])
      expect(serveOverHttps(origin), origin).toBe(false)
  })
})
