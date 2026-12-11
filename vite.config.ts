import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { apiDevPlugin } from './vite/api-dev-plugin.ts'
import { pwaOptions } from './vite/pwa-options.ts'

// https://vite.dev/config/
export default defineConfig({
  // The API bridge is for the dev server only. Vitest loads this config too and must not read env files.
  // The PWA plugin builds the manifest and service worker (vite/pwa-options.ts); under serve it only stubs its
  // `virtual:pwa-register/*` modules, so dev, e2e mode and Vitest run without a service worker.
  plugins: [react(), tailwindcss(), VitePWA(pwaOptions), ...(process.env.VITEST ? [] : [apiDevPlugin()])],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
})
