// The PWA set-up against SPEC §6.13 (PLAN M9.2). The built worker itself is checked in tests/e2e-pwa/.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { RuntimeCaching } from 'workbox-build'
import { describe, expect, it } from 'vitest'
import { manifest, pwaOptions } from './pwa-options.ts'

const root = (file: string) => fileURLToPath(new URL(`../${file}`, import.meta.url))

/** Which runtime rule, if any, takes a same-origin request (as the worker's router would: the first match). */
function ruleFor(path: string, mode: 'cors' | 'navigate' = 'cors'): RuntimeCaching | undefined {
  const url = new URL(path, 'https://promptpit.example')
  return pwaOptions.workbox!.runtimeCaching!.find((rule) => {
    const match = rule.urlPattern
    if (typeof match !== 'function') throw new Error('expected a function urlPattern')
    // Only the fields the patterns read.
    const options = { url, sameOrigin: true, request: { mode } } as unknown as Parameters<typeof match>[0]
    return Boolean(match(options))
  })
}

/** PNG width and height from the IHDR chunk. */
function pngSize(file: string): [number, number] {
  const bytes = readFileSync(root(file))
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

describe('web manifest (§6.13)', () => {
  it('matches the manifest table', () => {
    expect(manifest).toMatchObject({
      name: 'PromptPit',
      short_name: 'PromptPit',
      display: 'standalone',
      start_url: '/',
      theme_color: '#FFFFFF',
      background_color: '#FFFFFF',
    })
  })

  it('lists 64, 192 and 512 icons and a maskable 512, each a real PNG of that size in public/', () => {
    const icons = manifest.icons ?? []
    expect(icons.map((icon) => `${icon.sizes}${icon.purpose ? ` ${icon.purpose}` : ''}`)).toEqual([
      '64x64',
      '192x192',
      '512x512',
      '512x512 maskable',
    ])
    for (const icon of icons) {
      const file = `public${icon.src}`
      expect(existsSync(root(file)), file).toBe(true)
      const [width, height] = icon.sizes!.split('x').map(Number)
      expect(pngSize(file)).toEqual([width, height])
    }
  })

  it('has a 180 px Apple touch icon, and a dark-scheme theme colour beside the light one in index.html', () => {
    expect(pngSize('public/apple-touch-icon.png')).toEqual([180, 180])
    const html = readFileSync(root('index.html'), 'utf8')
    expect(html).toMatch(/<meta name="theme-color" content="#ffffff" media="\(prefers-color-scheme: light\)"/i)
    expect(html).toMatch(/<meta name="theme-color" content="#121216" media="\(prefers-color-scheme: dark\)"/i)
  })
})

describe('service worker (§6.13)', () => {
  it('asks before updating', () => {
    expect(pwaOptions.registerType).toBe('prompt')
  })

  it('precaches the shell, fonts and theme-boot.js, never MSW’s worker', () => {
    const workbox = pwaOptions.workbox!
    expect(workbox.globPatterns).toEqual([expect.stringMatching(/html.*js.*css.*woff2/)])
    expect(workbox.globIgnores).toContain('**/mockServiceWorker.js')
  })

  it('never answers a navigation to /api/ with the app shell (the sign-in callbacks)', () => {
    const denied = (path: string) => pwaOptions.workbox!.navigateFallbackDenylist!.some((re) => re.test(path))
    expect(denied('/api/auth/callback/github')).toBe(true)
    expect(denied('/api/auth/callback/google')).toBe(true)
    expect(denied('/api/data/feed')).toBe(true)
    expect(denied('/')).toBe(false)
    expect(denied('/u/someone')).toBe(false)
    expect(denied('/apiary')).toBe(false)
  })

  it('never caches data or auth answers', () => {
    for (const path of ['/api/data/feed', '/api/data/me', '/api/auth/get-session', '/api/auth/sign-in/email']) {
      expect(ruleFor(path)?.handler, path).toBe('NetworkOnly')
    }
    // A page navigation to /api/ is left to the browser: no rule takes it.
    expect(ruleFor('/api/auth/callback/github', 'navigate')).toBeUndefined()
  })

  it('caches no GitHub answer either: the proxy routes are /api/data/github/*, NetworkOnly (the server’s private max-age lets the browser cache)', () => {
    expect(ruleFor('/api/data/github/repo?owner=a&repo=b')?.handler).toBe('NetworkOnly')
    expect(pwaOptions.workbox!.runtimeCaching!.map((r) => r.options?.cacheName).filter(Boolean)).toEqual([])
  })

  it('leaves everything else alone', () => {
    expect(ruleFor('/assets/index.js')).toBeUndefined()
    expect(ruleFor('/api/link-preview?url=x')).toBeUndefined()
  })
})
