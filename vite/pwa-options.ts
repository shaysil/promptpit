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

/** GitHub proxy answers stay this long (stale-while-revalidate), matching the client's 10-minute staleTime. */
export const GITHUB_CACHE_SECONDS = 10 * 60

export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: 'prompt',
  // The app registers the worker itself (src/features/pwa/UpdateToast.tsx, `virtual:pwa-register/react`).
  injectRegister: false,
  manifest,
  devOptions: { enabled: false },
  workbox: {
    // The shell: the HTML, the code and styles, the fonts, the icons and theme-boot.js (public/ is in dist/ too).
    globPatterns: ['**/*.{html,js,css,woff2,svg,png,ico}'],
    // MSW's worker is for e2e mode only; the icon source is not a shipped icon.
    globIgnores: ['**/mockServiceWorker.js', '**/pwa-icon.svg'],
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
        urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/api/github/'),
        handler: 'StaleWhileRevalidate',
        options: {
          cacheName: 'github-api',
          expiration: { maxAgeSeconds: GITHUB_CACHE_SECONDS, maxEntries: 200 },
          cacheableResponse: { statuses: [200] },
        },
      },
    ],
  },
}
