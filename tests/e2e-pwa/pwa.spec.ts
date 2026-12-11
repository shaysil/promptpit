// The installable app (SPEC §6.13, PLAN M9.2), against a production build on the production server: the web manifest,
// the service worker under the server's CSP, the app shell offline, and what the worker never caches or answers.
import type { Page, TestInfo } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import { expect, test } from '../e2e/fixtures.ts'

const cards = (page: Page) => page.locator('main [data-slot="post-card"]')

/** Collects Content-Security-Policy violations the page reports. */
function watchCsp(page: Page): string[] {
  const violations: string[] = []
  page.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text())) violations.push(message.text())
  })
  return violations
}

/** Loads the feed and waits until the service worker is active and in control of the page. */
async function loadUnderWorker(page: Page) {
  await page.goto('/')
  await expect(cards(page).first()).toBeVisible()
  const script = await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL)
  expect(new URL(script!).pathname).toBe('/sw.js')
  // The first load is not controlled (prompt mode, no clients.claim); the next one is.
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
}

/** Every URL in Cache Storage. */
const cachedUrls = (page: Page) =>
  page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) urls.push(request.url)
    }
    return urls
  })

test('the manifest matches §6.13 and is linked from the page', async ({ page, request }) => {
  const response = await request.get('/manifest.webmanifest')
  expect(response.ok()).toBe(true)
  expect(response.headers()['content-type']).toContain('application/manifest+json')
  const manifest = await response.json()
  expect(manifest).toMatchObject({
    name: 'PromptPit',
    short_name: 'PromptPit',
    display: 'standalone',
    start_url: '/',
    theme_color: '#FFFFFF',
    background_color: '#FFFFFF',
  })
  for (const icon of manifest.icons as { src: string }[]) {
    const file = await request.get(icon.src)
    expect(file.ok(), icon.src).toBe(true)
    expect(file.headers()['content-type']).toBe('image/png')
  }
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
})

test('the service worker registers under the server’s CSP', async ({ page }) => {
  const violations = watchCsp(page)
  const response = await page.goto('/')
  expect(response!.headers()['content-security-policy']).toContain("worker-src 'self'")
  await loadUnderWorker(page)
  expect(violations).toEqual([])
})

/** The Post tab on phones (the /compose page), the Post item of the top bar elsewhere (the dialog). */
async function openComposer(page: Page, testInfo: TestInfo) {
  if (testInfo.project.name === 'phone') {
    await page.getByRole('navigation').getByRole('link', { name: en.nav.post, exact: true }).click()
    await expect(page).toHaveURL(/\/compose$/)
    return page.locator('main')
  }
  await page.getByRole('banner').getByRole('button', { name: en.nav.post }).click()
  const dialog = page.getByRole('dialog', { name: en.composer.title })
  await expect(dialog).toBeVisible()
  return dialog
}

test('opened offline, the shell and nav render and the feed shows the offline state, not posts', async ({
  page,
  context,
}, testInfo: TestInfo) => {
  await loadUnderWorker(page)
  await context.setOffline(true)
  await page.reload()

  await expect(page.getByRole('navigation', { name: en.app.mainNavigation })).toBeVisible()
  await expect(page.getByRole('main').getByText(en.states.offline, { exact: true })).toBeVisible()
  await expect(cards(page)).toHaveCount(0)
  // The composer's code is precached, so it opens; with no session answer there is nobody to post as.
  const form = await openComposer(page, testInfo)
  await form.getByRole('textbox', { name: en.composer.caption.text }).fill('Written offline')
  await expect(form.getByRole('button', { name: en.composer.post, exact: true })).toBeDisabled()
})

test('when the connection drops, Post is refused with the offline message and the draft stays', async ({
  page,
  context,
}, testInfo: TestInfo) => {
  await loadUnderWorker(page)
  const form = await openComposer(page, testInfo)
  await context.setOffline(true)
  await form.getByRole('textbox', { name: en.composer.caption.text }).fill('Written offline')
  await form.getByRole('button', { name: en.composer.post, exact: true }).click()
  await expect(page.getByText(en.composer.error.offline, { exact: true })).toBeVisible()
  await expect(form.getByRole('textbox', { name: en.composer.caption.text })).toHaveValue('Written offline')
})

test('no data or auth answer is ever in Cache Storage', async ({ page }) => {
  await loadUnderWorker(page)
  await page.goto('/people')
  await page.goto('/')
  await expect(cards(page).first()).toBeVisible()
  const urls = await cachedUrls(page)
  expect(urls.length).toBeGreaterThan(0)
  expect(urls.filter((url) => /\/api\/(data|auth)\//.test(new URL(url).pathname))).toEqual([])
})

test('a navigation to a sign-in callback reaches the server, not the app shell', async ({ page }) => {
  await loadUnderWorker(page)
  const callback = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/callback/github')
  await page.goto('/api/auth/callback/github?code=e2e&state=e2e')
  const answer = await callback
  // The server's own answer (a redirect after the failed sign-in), never the precached index.html.
  expect(answer.fromServiceWorker()).toBe(false)
  expect(answer.status()).toBeGreaterThanOrEqual(300)
  expect(answer.status()).toBeLessThan(400)
})
