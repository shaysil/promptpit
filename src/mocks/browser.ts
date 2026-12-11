// The browser mock worker (SPEC §8.7), started by src/main.tsx only when VITE_MOCK_API is '1' (`npm run dev:e2e`).
// A request no handler matches (all app data and auth) bypasses the worker and reaches the local server.
import { setupWorker } from 'msw/browser'
import { handlers } from './handlers'

export async function startMockWorker(): Promise<void> {
  const worker = setupWorker(...handlers)
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true, serviceWorker: { url: '/mockServiceWorker.js' } })
}
