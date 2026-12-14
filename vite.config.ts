import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { apiDevPlugin } from './vite/api-dev-plugin.ts'
import { chunkFileNames, pwaOptions } from './vite/pwa-options.ts'
import { zodSlimPlugin } from './vite/zod-slim.ts'

// https://vite.dev/config/
export default defineConfig({
  // The API bridge is for the dev server only. Vitest loads this config too and must not read env files.
  // The PWA plugin builds the manifest and service worker (vite/pwa-options.ts); under serve it only stubs its
  // `virtual:pwa-register/*` modules, so dev and e2e mode run without a service worker. Vitest gets a stub module instead.
  plugins: [react(), tailwindcss(), zodSlimPlugin(), ...(process.env.VITEST ? [] : [VitePWA(pwaOptions), apiDevPlugin()])],
  // `manifest`: scripts/check-bundle.mjs reads the feed route's chunks from it (`npm run size`).
  build: { manifest: true, rolldownOptions: { output: { chunkFileNames } } },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
      ...(process.env.VITEST
        ? { 'virtual:pwa-register/react': fileURLToPath(new URL('./src/test/pwa-register-stub.ts', import.meta.url)) }
        : {}),
    },
  },
})
