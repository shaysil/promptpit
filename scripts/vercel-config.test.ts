// vercel.json response headers (SEC.3, SPEC §8.5 "Our own response headers"): a CSP for the app and the usual hardening
// headers on every route. What the policy allows is what the app loads: its own scripts, styles and self-hosted fonts;
// images, video and framed previews from any https site (link previews, the code and live viewers, YouTube and Vimeo);
// requests to its own origin only.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

interface VercelConfig {
  headers?: { source: string; headers: { key: string; value: string }[] }[]
}

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const config = JSON.parse(read('vercel.json')) as VercelConfig

const everyRoute = (config.headers ?? []).filter((entry) => ['/(.*)', '/:path*', '/:path(.*)'].includes(entry.source))
const header = (name: string) => everyRoute.flatMap((entry) => entry.headers).find((h) => h.key.toLowerCase() === name.toLowerCase())?.value

/** `default-src 'self'; img-src 'self' https:` into { 'default-src': ["'self'"], 'img-src': ["'self'", 'https:'] }. */
function parseCsp(value: string): Record<string, string[]> {
  const policy: Record<string, string[]> = {}
  for (const part of value.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/)
    if (name) policy[name.toLowerCase()] = sources
  }
  return policy
}

describe('vercel.json headers', () => {
  it('has one headers entry for every route', () => {
    expect(everyRoute).toHaveLength(1)
  })

  it('sends the hardening headers', () => {
    expect(header('X-Content-Type-Options')).toBe('nosniff')
    expect(header('X-Frame-Options')).toBe('DENY')
    // Not no-referrer: YouTube embeds break without a referrer (SPEC §8.5).
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
    const permissions = header('Permissions-Policy') ?? ''
    for (const feature of ['camera', 'microphone', 'geolocation']) expect(permissions).toContain(`${feature}=()`)
  })

  describe('Content-Security-Policy', () => {
    const csp = parseCsp(header('Content-Security-Policy') ?? '')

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
})

describe('index.html', () => {
  it('has no inline script, which script-src \'self\' would block', () => {
    const scripts = read('index.html').match(/<script\b[^>]*>/gi) ?? []
    expect(scripts.length).toBeGreaterThan(0)
    for (const tag of scripts) expect(tag, tag).toMatch(/\bsrc=/)
    expect(read('index.html')).not.toMatch(/<script\b[^>]*>[^<\s]/i)
    expect(read('index.html')).not.toMatch(/\son[a-z]+\s*=/i)
  })
})
