import './index.css'
import { bootstrap } from './bootstrap.tsx'

/** In e2e mode (`.env.e2e`) the proxy routes answer from fixtures (SPEC §8.7); the import is left out of other builds. */
async function mockProxyRoutes(): Promise<void> {
  if (import.meta.env.VITE_MOCK_API !== '1') return
  const { startMockWorker } = await import('./mocks/browser')
  await startMockWorker()
}

mockProxyRoutes()
  .catch((e: unknown) => console.error('mock worker failed to start', e))
  .then(() => bootstrap(document.getElementById('root')!))
  .catch((e: unknown) => console.error('bootstrap failed', e))
