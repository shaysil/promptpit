// The Shelves home screen over the seeded database (SPEC §6.3, CLEAN-PASS §4 and §7).
import type { Page } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'

const rows = (page: Page) => page.locator('[data-slot="post-row"]')
const shelfHeading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name })

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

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
