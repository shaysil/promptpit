// The PWA set-up against SPEC §6.13 (PLAN M9.2). The built worker itself is checked in tests/e2e-pwa/.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { RuntimeCaching } from 'workbox-build'
import { describe, expect, it, vi } from 'vitest'
import { chunkFileNames, manifest, pwaOptions } from './pwa-options.ts'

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

  it('precaches the shell, fonts and theme-boot.js', () => {
    const workbox = pwaOptions.workbox!
    expect(workbox.globPatterns).toEqual([expect.stringMatching(/html.*js.*css.*woff2/)])
  })

  it('answers navigations network first, so the server’s current headers (the CSP) reach the page; the precached shell is only the offline fallback', () => {
    const workbox = pwaOptions.workbox!
    // No NavigationRoute (`navigateFallback`) and no directory-index match: either would serve the precached index.html
    // first, with the headers of the day it was cached (a CSP from before an env change stayed in place for ever).
    // vite-plugin-pwa defaults it to 'index.html' unless the key is present (Object.assign), so the key must exist.
    expect(workbox).toHaveProperty('navigateFallback', undefined)
    expect(workbox.directoryIndex).toBeNull()
    const rule = ruleFor('/', 'navigate')
    expect(rule?.handler).toBeTypeOf('function')
    expect(ruleFor('/people', 'navigate')).toBe(rule)
    expect(ruleFor('/u/someone', 'navigate')).toBe(rule)
    expect(ruleFor('/assets/index.js')).toBeUndefined()
  })

  describe('the navigation handler', () => {
    const handler = () => pwaOptions.workbox!.runtimeCaching!.find((r) => typeof r.handler === 'function')!.handler as (o: {
      request: Request
    }) => Promise<Response>
    const request = new Request('https://promptpit.example/people')

    it('returns the network answer, headers and all, and keeps no copy of it', async () => {
      const network = new Response('fresh', { headers: { 'content-security-policy': "connect-src 'self' https://bucket.example" } })
      const fetchSpy = vi.fn().mockResolvedValue(network)
      const caches = { match: vi.fn() }
      vi.stubGlobal('fetch', fetchSpy)
      vi.stubGlobal('caches', caches)
      try {
        const response = await handler()({ request })
        expect(response).toBe(network)
        expect(caches.match).not.toHaveBeenCalled()
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('falls back to the precached index.html (whatever its revision) when the network fails', async () => {
      const shell = new Response('shell')
      const caches = { match: vi.fn().mockResolvedValue(shell) }
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
      vi.stubGlobal('caches', caches)
      try {
        expect(await handler()({ request })).toBe(shell)
        expect(caches.match).toHaveBeenCalledWith('/index.html', { ignoreSearch: true })
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('answers a network error when there is neither network nor shell', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
      vi.stubGlobal('caches', { match: vi.fn().mockResolvedValue(undefined) })
      try {
        expect((await handler()({ request })).type).toBe('error')
      } finally {
        vi.unstubAllGlobals()
      }
    })
  })

  it('never answers a navigation to /api/ with the app shell (the sign-in callbacks)', () => {
    for (const path of ['/api/auth/callback/github', '/api/auth/callback/google', '/api/data/feed']) {
      expect(ruleFor(path, 'navigate'), path).toBeUndefined()
    }
    expect(ruleFor('/apiary', 'navigate')).toBeDefined()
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
    expect(pwaOptions.workbox!.runtimeCaching!.map((r) => r.options?.cacheName).filter(Boolean)).toEqual(['shiki'])
  })

  it('leaves everything else alone', () => {
    expect(ruleFor('/assets/index.js')).toBeUndefined()
    expect(ruleFor('/api/link-preview?url=x')).toBeUndefined()
  })
})

describe('Shiki stays out of the precache (§6.5.4: loaded only when the code viewer opens)', () => {
  it('puts every chunk with Shiki code under assets/shiki/, and other chunks under assets/', () => {
    const shikiChunk = { moduleIds: ['C:\\app\\node_modules\\@shikijs\\langs\\dist\\tsx.mjs'] }
    const shikiCore = { moduleIds: ['/app/node_modules/shiki/dist/core.mjs', '/app/src/features/github/highlight.ts'] }
    const appChunk = { moduleIds: ['/app/src/features/github/CodeViewer.tsx', '/app/node_modules/dompurify/dist/purify.es.mjs'] }
    expect(chunkFileNames(shikiChunk)).toBe('assets/shiki/[name]-[hash].js')
    expect(chunkFileNames(shikiCore)).toBe('assets/shiki/[name]-[hash].js')
    expect(chunkFileNames(appChunk)).toBe('assets/[name]-[hash].js')
  })

  it('leaves assets/shiki/ out of the precache and caches it at run time, cache first', () => {
    expect(pwaOptions.workbox!.globIgnores).toContain('assets/shiki/**')
    expect(ruleFor('/assets/shiki/tsx-abc123.js')?.handler).toBe('CacheFirst')
    expect(ruleFor('/assets/index-abc123.js')).toBeUndefined()
  })
})
