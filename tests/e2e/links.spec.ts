// Link previews (SPEC §6.6, §6.4.2): the composer shows the card of a pasted address, posting stores it, and the feed
// draws it from the stored snapshot without asking the server again. The server answers `/api/data/link-preview` from
// two sample sites (`PP_GITHUB_FIXTURES=1`, shared/link-fixtures.ts); their images are stubbed here. Every post a test
// makes is deleted again by its author.
import type { Page, TestInfo } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'

type Strings = typeof en

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const ENGLISH_SITE = 'https://articles.example.com/prompt-patterns'
const HEBREW_SITE = 'https://maamar.example.com/'
const previewRequests = (page: Page) => {
  const urls: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/data/link-preview') urls.push(request.url())
  })
  return urls
}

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

async function openComposer(page: Page, testInfo: TestInfo, t: Strings) {
  await page.goto('/')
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

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`link previews (${lang})`, () => {
    test.use({ lang })
    let cleanup: () => Promise<void>

    test.beforeEach(async ({ page }) => {
      cleanup = trackPosts(page)
      await page.route(/https:\/\/(articles|maamar)\.example\.com\/.*\.(png|ico)$/, (route) =>
        route.fulfill({ contentType: 'image/png', body: PIXEL }),
      )
    })
    test.afterEach(async () => {
      await cleanup()
    })

    test('shows the card in the composer, posts it, and the feed draws it from the snapshot', async ({ page }, testInfo) => {
      const requests = previewRequests(page)
      const form = await openComposer(page, testInfo, t)
      const caption = `e2e preview ${lang} ${Date.now()}`
      await form.getByRole('button', { name: t.composer.type.link, exact: true }).click()
      await form.getByRole('combobox', { name: t.composer.caption.optional }).fill(caption)
      await form.getByRole('textbox', { name: t.composer.link.label }).fill(ENGLISH_SITE)
      const preview = form.locator('[data-slot="link-card"]')
      await expect(preview).toContainText('Ten prompt patterns that work')
      await expect(preview).toContainText('Example Articles')
      await expect(preview.locator('img').first()).toBeVisible()
      expect(requests).toHaveLength(1)

      await form.getByRole('button', { name: t.composer.post, exact: true }).click()
      await expect(page.getByText(t.composer.posted, { exact: true })).toBeVisible()
      // By its caption: the other project's run may post at the same time.
      const mine = page.locator('main [data-slot="post-card"]', { hasText: caption })
      await expect(mine).toBeVisible()
      const card = mine.locator('[data-slot="link-card"]')
      await expect(card).toContainText('Ten prompt patterns that work')
      await expect(card).toHaveAttribute('href', ENGLISH_SITE)
      await expect(card).toHaveAttribute('target', '_blank')

      // After a reload the feed and the post page read the stored snapshot: no further request to the route.
      await page.reload()
      await expect(mine.locator('[data-slot="link-card"]')).toContainText('Ten prompt patterns that work')
      expect(requests).toHaveLength(1)
    })

    test('a Hebrew site reads right to left, and an address with no sample site gets the host name', async ({ page }, testInfo) => {
      const form = await openComposer(page, testInfo, t)
      await form.getByRole('button', { name: t.composer.type.link, exact: true }).click()
      const field = form.getByRole('textbox', { name: t.composer.link.label })
      await field.fill(HEBREW_SITE)
      const preview = form.locator('[data-slot="link-card"]')
      await expect(preview.getByText('עשרה דפוסי פרומפט שעובדים')).toHaveAttribute('dir', 'rtl')
      await expect(preview.getByText('מאמרים לדוגמה')).toBeVisible()
      await field.fill('https://plain.example.org/x')
      await expect(preview).toContainText('plain.example.org')
      await expect(preview).not.toContainText('עשרה')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    })

    test('a YouTube link previews as a player and asks the server for no card', async ({ page }, testInfo) => {
      const requests = previewRequests(page)
      const form = await openComposer(page, testInfo, t)
      await form.getByRole('button', { name: t.composer.type.link, exact: true }).click()
      await form.getByRole('textbox', { name: t.composer.link.label }).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
      await expect(form.locator('[data-slot="video"]')).toBeVisible()
      await expect(form.locator('[data-slot="link-card"]')).toHaveCount(0)
      await page.waitForTimeout(600)
      expect(requests).toHaveLength(0)
    })
  })
}
