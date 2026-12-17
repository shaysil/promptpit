import { defineConfig, devices } from '@playwright/test'
import { E2E_ENV } from './tests/e2e/env.ts'

// PLAN M0.2: Chromium only, phone + desktop, 2 workers (low-memory machine).
// The e2e server runs in `e2e` mode (.env.e2e: its own local database) on its own port.
export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  workers: 2,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  // The dev server transforms each module on its first request, and two workers share a small machine: a lazy screen
  // can take longer than the default 5 s to show. The checks are the same; they only wait longer before they fail.
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev:e2e',
    // Passed explicitly too, so a DATABASE_URL in the shell cannot point the e2e server somewhere else.
    env: E2E_ENV,
    url: 'http://localhost:5174',
    reuseExistingServer: true,
    timeout: 120_000,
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
