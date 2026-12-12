// The PWA set-up (PLAN M9.2, SPEC §6.13): the web manifest, the precache and the runtime caching of the service worker
// that vite-plugin-pwa generates at build time. `npm run dev` has no service worker (devOptions off), so MSW's worker in
// e2e mode is never in its way.
//
// Never cached: /api/data/* and /api/auth/* (a person's data and the session; NetworkOnly). A page navigation to
// /api/* (the GitHub and Google sign-in callbacks) always reaches the server, never the app shell.
import type { ManifestOptions, VitePWAOptions } from 'vite-plugin-pwa'

/** The manifest table of SPEC §6.13. The dark-scheme theme colour is a `<meta name="theme-color">` in index.html. */
export const manifest: Partial<ManifestOptions> = {
  name: 'PromptPit',
  short_name: 'PromptPit',
  display: 'standalone',
  start_url: '/',
  scope: '/',
  theme_color: '#FFFFFF',
  background_color: '#FFFFFF',
  // Made from public/pwa-icon.svg by `npm run pwa:assets` (pwa-assets.config.ts).
  icons: [
    { src: '/pwa-64x64.png', sizes: '64x64', type: 'image/png' },
    { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
    { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
    { src: '/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}

/**
 * Rolldown's `output.chunkFileNames`: a chunk with Shiki code (its core, engine, grammars and themes, about 1.2 MB) goes
 * under `assets/shiki/`, which the precache leaves out. Those chunks load only when the code viewer opens (§6.5.4), and
 * the worker keeps them then (the runtime rule below), so an install does not download them.
 */
export function chunkFileNames(chunk: { moduleIds: readonly string[] }): string {
  return chunk.moduleIds.some((id) => /[\\/]node_modules[\\/](?:shiki|@shikijs)[\\/]/.test(id))
    ? 'assets/shiki/[name]-[hash].js'
    : 'assets/[name]-[hash].js'
}

export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: 'prompt',
  // The app registers the worker itself (src/features/pwa/UpdateToast.tsx, `virtual:pwa-register/react`).
  injectRegister: false,
  manifest,
  devOptions: { enabled: false },
  workbox: {
    // The shell: the HTML, the code and styles, the fonts, the icons and theme-boot.js (public/ is in dist/ too).
    globPatterns: ['**/*.{html,js,css,woff2,svg,png,ico}'],
    // The icon source is not a shipped icon. Shiki loads only with the code viewer (chunkFileNames above).
    globIgnores: ['**/pwa-icon.svg', 'assets/shiki/**'],
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [/^\/api\//],
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      {
        // Serialised into sw.js: the function may use only its own arguments. Page navigations are left to the browser.
        urlPattern: ({ url, sameOrigin, request }) =>
          sameOrigin &&
          request.mode !== 'navigate' &&
          (url.pathname.startsWith('/api/data/') || url.pathname.startsWith('/api/auth/')),
        handler: 'NetworkOnly',
      },
      {
        // Shiki's chunks, the first time the code viewer loads them; the file names carry a hash, so they never go stale.
        urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/shiki/'),
        handler: 'CacheFirst',
        options: { cacheName: 'shiki', expiration: { maxEntries: 40 } },
      },
    ],
  },
}
