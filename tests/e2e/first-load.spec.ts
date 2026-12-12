// The first load of the feed (SPEC §10.2): on a device that last saw a member signed in, /me and the first feed page are
// asked for while get-session is still out, not after it. get-session is held back here, so the order shows.
import type { Request } from '@playwright/test'
import { expect, test } from './fixtures.ts'

const HOLD_MS = 1500

test('/me and the first feed page start while get-session is still out', async ({ page }) => {
  // The hint the app itself writes after an answer (src/data/session-hint.ts).
  await page.addInitScript(() => {
    if (window === window.top) localStorage.setItem('pp.signedIn', 'e2e-hint')
  })
  const started: Record<string, number> = {}
  const t0 = Date.now()
  page.on('request', (request: Request) => {
    const url = new URL(request.url())
    const key = url.pathname === '/api/data/feed' ? `feed?${url.search}` : url.pathname
    if (url.pathname.startsWith('/api/')) started[key] ??= Date.now() - t0
  })
  await page.route('**/api/auth/get-session', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS))
    await route.continue()
  })
  await page.goto('/')
  await expect(page.locator('[data-slot="post-card"]').first()).toBeVisible()

  const session = started['/api/auth/get-session']!
  const me = started['/api/data/me']!
  const feedKey = Object.keys(started).find((key) => key.startsWith('feed?') && key.includes('limit=10') && key.includes('filter=all'))!
  expect(feedKey, JSON.stringify(started)).toBeDefined()
  // Both went out within a moment of get-session, well before it was answered.
  expect(me - session, JSON.stringify(started)).toBeLessThan(HOLD_MS / 2)
  expect(started[feedKey]! - session, JSON.stringify(started)).toBeLessThan(HOLD_MS / 2)
})

test('with no hint nothing is asked for ahead of get-session', async ({ page }) => {
  const started: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/')) started.push(path)
  })
  await page.route('**/api/auth/get-session', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700))
    await route.continue()
  })
  await page.goto('/')
  await page.waitForTimeout(400)
  expect(started.filter((path) => path !== '/api/auth/get-session' && !path.startsWith('/api/data/social'))).toEqual([])
})
