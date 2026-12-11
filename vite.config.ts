import { rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { apiDevPlugin } from './vite/api-dev-plugin.ts'
import { pwaOptions } from './vite/pwa-options.ts'

/**
 * The MSW worker in public/ (`npx msw init public`, SPEC §8.7) serves the dev and e2e mocks only: a build in any other
 * mode deletes it from the output, so production never ships it (src/main.tsx starts it only with VITE_MOCK_API=1).
 */
function dropMockWorker(): Plugin {
  let worker: string | undefined
  return {
    name: 'promptpit:drop-mock-worker',
    apply: 'build',
    configResolved(config) {
      worker = config.mode === 'e2e' ? undefined : path.resolve(config.root, config.build.outDir, 'mockServiceWorker.js')
    },
    closeBundle() {
      if (worker) rmSync(worker, { force: true })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // The API bridge is for the dev server only. Vitest loads this config too and must not read env files.
  // The PWA plugin builds the manifest and service worker (vite/pwa-options.ts); under serve it only stubs its
  // `virtual:pwa-register/*` modules, so dev and e2e mode run without a service worker. Vitest gets a stub module instead.
  plugins: [react(), tailwindcss(), dropMockWorker(), ...(process.env.VITEST ? [] : [VitePWA(pwaOptions), apiDevPlugin()])],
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
