import { defineConfig, devices } from '@playwright/test'
import { E2E_ENV } from './tests/e2e/env.ts'

// PLAN M9.2: the service worker, the manifest and offline, against a production build served by the production server
// (server/index.ts, with its CSP and caching headers) on its own port, over the local e2e database. No MSW: a build
// has no mock worker, and the e2e mode's VITE_MOCK_API is left out of the build.
const PORT = 4174
const baseURL = `http://localhost:${PORT}`
const { VITE_MOCK_API: _mock, ...serverEnv } = E2E_ENV

export default defineConfig({
  testDir: './tests/e2e-pwa',
  // The same fresh e2e database and accounts as the main e2e run (M2.11).
  globalSetup: './tests/e2e/global-setup.ts',
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    // Service workers are on (Playwright's default), and each test gets a fresh context, so a fresh registration.
    serviceWorkers: 'allow',
  },
  webServer: {
    command: 'npm run preview:e2e',
    // Passed explicitly, so a DATABASE_URL in the shell cannot point the server somewhere else.
    env: { ...serverEnv, BETTER_AUTH_URL: baseURL, PORT: String(PORT) },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240_000,
  },
  projects: [
    {
      name: 'phone',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
})
