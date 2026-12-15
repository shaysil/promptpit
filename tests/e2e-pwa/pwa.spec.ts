// The installable app (SPEC §6.13, PLAN M9.2), against a production build on the production server: the web manifest,
// the service worker under the server's CSP, the app shell offline, and what the worker never caches or answers.
import type { Page, TestInfo } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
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
async function openComposer(page: Page, testInfo: TestInfo, t: typeof en = en) {
  if (testInfo.project.name === 'phone') {
    await page.getByRole('navigation').getByRole('link', { name: t.nav.post, exact: true }).click()
    await expect(page).toHaveURL(/\/compose$/)
    return page.locator('main')
  }
  await page.getByRole('banner').getByRole('button', { name: t.nav.post }).click()
  const dialog = page.getByRole('dialog', { name: t.composer.title })
  await expect(dialog).toBeVisible()
  return dialog
}

/** Deletes every post the page creates, when the test is over. */
function trackPosts(page: Page) {
  const ids: string[] = []
  page.on('response', async (response) => {
    if (response.request().method() !== 'POST' || new URL(response.url()).pathname !== '/api/data/posts' || !response.ok()) return
    ids.push(((await response.json()) as { data: { id: string } }).data.id)
  })
  return async () => {
    for (const id of ids) await page.evaluate((postId) => fetch(`/api/data/posts/${postId}`, { method: 'DELETE' }), id)
  }
}

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`opened offline (${lang})`, () => {
    test.use({ lang })

    test('the shell, nav and the feed’s offline state; the earlier draft shows, Post is refused, and posts once online', async ({
      page,
      context,
    }, testInfo: TestInfo) => {
      const cleanup = trackPosts(page)
      const before = `Draft from before ${lang} ${Date.now()}`
      await loadUnderWorker(page)
      let form = await openComposer(page, testInfo, t)
      const field = () => form.getByRole('combobox', { name: t.composer.caption.text })
      await field().fill(before)
      await expect(form.getByText(t.composer.draft.saved, { exact: true })).toBeVisible()

      await context.setOffline(true)
      await page.goto('/')
      await expect(page.getByRole('navigation', { name: t.app.mainNavigation })).toBeVisible()
      await expect(page.getByRole('main').getByText(t.states.offline, { exact: true })).toBeVisible()
      await expect(cards(page)).toHaveCount(0)

      // The composer's code is precached; the member who last used the device still owns the draft.
      form = await openComposer(page, testInfo, t)
      await expect(field()).toHaveValue(before)
      await field().press('End')
      await field().pressSequentially(' and more')
      const post = form.getByRole('button', { name: t.composer.post, exact: true })
      await post.click()
      await expect(page.getByText(t.composer.error.offline, { exact: true })).toBeVisible()
      await expect(field()).toHaveValue(`${before} and more`)

      await context.setOffline(false)
      await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true)
      await post.click()
      await expect(page.getByText(t.composer.posted, { exact: true })).toBeVisible()
      await expect(cards(page).first()).toContainText(`${before} and more`)
      await cleanup()
    })
  })
}

test('when the connection drops, Post is refused with the offline message and the draft stays', async ({
  page,
  context,
}, testInfo: TestInfo) => {
  await loadUnderWorker(page)
  const form = await openComposer(page, testInfo)
  await context.setOffline(true)
  await form.getByRole('combobox', { name: en.composer.caption.text }).fill('Written offline')
  await form.getByRole('button', { name: en.composer.post, exact: true }).click()
  await expect(page.getByText(en.composer.error.offline, { exact: true })).toBeVisible()
  await expect(form.getByRole('combobox', { name: en.composer.caption.text })).toHaveValue('Written offline')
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

test('a navigation online gets the server’s current headers; the precached shell is only the offline fallback', async ({ page, context }) => {
  await loadUnderWorker(page)
  // Age the precached shell the way production did: the same page, but with the CSP it was cached with (the S3 bucket was
  // added to the CSP by env later, and an env-only redeploy leaves the precache revision as it was).
  const stale = "default-src 'self'; connect-src 'self'; x-stale-shell"
  await page.evaluate(async (csp) => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const key of await cache.keys()) {
        if (new URL(key.url).pathname !== '/index.html') continue
        const old = await cache.match(key)
        await cache.put(key, new Response(await old!.text(), { headers: { 'content-type': 'text/html', 'content-security-policy': csp } }))
      }
    }
  }, stale)

  const online = await page.reload()
  expect(online!.headers()['content-security-policy']).not.toContain('x-stale-shell')
  expect(online!.headers()['content-security-policy']).toContain("connect-src 'self'")
  await expect(cards(page).first()).toBeVisible()
  // A deep link takes the same way.
  const people = await page.goto('/people')
  expect(people!.headers()['content-security-policy']).not.toContain('x-stale-shell')

  // Offline, the precached shell answers.
  await context.setOffline(true)
  const offline = await page.goto('/people')
  expect(offline!.headers()['content-security-policy']).toContain('x-stale-shell')
  await expect(page.getByRole('navigation').first()).toBeVisible()
})
