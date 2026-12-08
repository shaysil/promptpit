// The Shelves home screen over the seeded database (SPEC §6.3, CLEAN-PASS §4 and §7).
import type { Page } from '@playwright/test'
import { SEED_POSTS } from '../../api/_db/seed/posts.ts'
import { WELCOME_PACKAGE } from '../../api/_db/seed/welcome.ts'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'

const rows = (page: Page) => page.locator('[data-slot="post-row"]')
const shelfHeading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name })

// Against the set viewport: a phone widens `window.innerWidth` to fit content that overflows.
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

/** The ids of the posts the screen links to (prompt cards and rows), sorted. */
const shownPosts = (page: Page) =>
  page
    .locator('a[href^="/p/"]')
    .evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')!.slice(3)))].sort())

/** A new member's friends come with the welcome package; the e2e member has posted nothing. */
const friendsPosts = SEED_POSTS.filter((p) => WELCOME_PACKAGE.friends.includes(p.authorId))
  .map((p) => p.id)
  .sort()

const promptCard = (page: Page, id: string) => page.locator(`[data-slot="prompt-card"]:has(a[href="/p/${id}"])`)
const fitsWidth = (element: Element) => element.scrollWidth <= element.clientWidth

/** Visible buttons and links whose box, or `hit-area` pseudo-element, is under 44 x 44 px. */
const smallTargets = (page: Page) =>
  page.locator('a:visible, button:visible').evaluateAll((elements) =>
    elements.flatMap((el) => {
      const box = el.getBoundingClientRect()
      if (box.width <= 1 && box.height <= 1) return [] // visually hidden until focused (the skip link)
      const after = getComputedStyle(el, '::after')
      const grown = after.content !== 'none' && after.position === 'absolute'
      const width = Math.max(box.width, grown ? parseFloat(after.width) || 0 : 0)
      const height = Math.max(box.height, grown ? parseFloat(after.height) || 0 : 0)
      const name = el.getAttribute('aria-label') ?? el.textContent
      return width < 43.5 || height < 43.5 ? [`${name}: ${width} x ${height}`] : []
    }),
  )

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`home (${lang})`, () => {
    test.use({ lang })

    test.beforeEach(async ({ page }) => {
      await page.goto('/')
      await expect(shelfHeading(page, t.feed.shelf.latest)).toBeVisible()
    })

    test('shows the three shelves and loads more posts on scroll', async ({ page }) => {
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
      await expect(shelfHeading(page, t.feed.shelf.live)).toBeVisible()
      await expect(shelfHeading(page, t.feed.shelf.prompts)).toBeVisible()
      // Prompts are always left to right, also on the Hebrew page.
      await expect(page.locator('[data-slot="prompt-block"] p').first()).toHaveCSS('direction', 'ltr')

      await expect(rows(page).first()).toBeVisible()
      const first = await rows(page).count()
      await expect(async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        expect(await rows(page).count()).toBeGreaterThan(first)
      }).toPass()
      expect(await noSidewaysScroll(page)).toBe(true)
    })

    test('the Friends tab and the filters live in the URL', async ({ page }) => {
      await page.getByRole('link', { name: t.feed.tab.friends, exact: true }).click()
      await expect(page).toHaveURL(/\?tab=friends$/)
      await expect(shelfHeading(page, t.feed.shelf.latest)).toBeVisible()
      // Only the friends' posts, and all of them.
      await expect(async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        expect(await shownPosts(page)).toEqual(friendsPosts)
      }).toPass()

      const phone = page.viewportSize()!.width < 640
      if (phone) {
        await page.getByRole('button', { name: t.feed.filterButton.replace('{{filter}}', t.feed.filter.allPosts) }).click()
        await page.getByRole('menuitemradio', { name: t.feed.filter.projects }).click()
      } else {
        await page.getByRole('link', { name: t.feed.filter.projects, exact: true }).click()
      }
      await expect(page).toHaveURL(/\?tab=friends&filter=projects$/)
      await expect(page.locator('[data-slot="large-tile"]').first()).toBeVisible()
      await expect(rows(page)).toHaveCount(0)
      expect(await noSidewaysScroll(page)).toBe(true)
    })

    test('long and mixed-direction content stays inside the screen', async ({ page }) => {
      const width = page.viewportSize()!.width
      // p-35: the 6,000-character prompt. p-32: a Hebrew caption with English words above an English prompt.
      for (const id of ['p-35', 'p-32']) {
        const card = promptCard(page, id)
        await card.scrollIntoViewIfNeeded()
        const text = card.locator('[data-slot="prompt-block"] p')
        await expect(text).toHaveAttribute('dir', 'ltr')
        await expect(text).toHaveCSS('direction', 'ltr')
        expect(await text.evaluate(fitsWidth)).toBe(true)
        expect((await card.boundingBox())!.width).toBeLessThanOrEqual(width)
        expect(await noSidewaysScroll(page)).toBe(true)
      }
      await expect(promptCard(page, 'p-32').locator(':scope > p')).toHaveCSS('direction', 'rtl')

      // p-20: the 300-character unbroken URL, further down the list.
      const row = page.locator('[data-slot="post-row"]:has(a[href="/p/p-20"])')
      await expect(async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await expect(row).toBeVisible({ timeout: 1000 })
      }).toPass()
      await row.scrollIntoViewIfNeeded()
      await expect(row.locator('[data-slot="mono-line"]')).toHaveCSS('direction', 'ltr')
      expect(await row.evaluate(fitsWidth)).toBe(true)
      expect(await noSidewaysScroll(page)).toBe(true)
    })

    test('a compact row opens its post', async ({ page }) => {
      await rows(page).first().click()
      await expect(page).toHaveURL(/\/p\/[^/]+$/)
    })

    test('on a phone the first shelf heading is near the top and every target is 44 px', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone', 'a 390 x 844 phone check')
      const box = await page.getByRole('heading', { level: 2 }).first().boundingBox()
      expect(box!.y).toBeLessThanOrEqual(120)
      await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0)
      expect(await smallTargets(page)).toEqual([])
    })
  })
}
