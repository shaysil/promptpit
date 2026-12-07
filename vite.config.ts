import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { apiDevPlugin } from './vite/api-dev-plugin.ts'

// https://vite.dev/config/
export default defineConfig({
  // The API bridge is for the dev server only. Vitest loads this config too and must not read env files.
  plugins: [react(), tailwindcss(), ...(process.env.VITEST ? [] : [apiDevPlugin()])],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
})
