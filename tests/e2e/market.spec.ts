// The market page (MK.13): the address is the state, the chips scroll inside their own row, the page never scrolls sideways.
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures.ts'

const noSidewaysScroll = (page: Page) => page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)

for (const [lang, s] of [
  ['en', { title: 'Market', all: 'All', saved: 'Saved', search: 'Search the market' }],
  ['he', { title: 'שוק', all: 'הכול', saved: 'שמורים', search: 'חיפוש בשוק' }],
] as const) {
  test.describe(`the market page in ${lang}`, () => {
    test.use({ lang })

    test('has no sideways scroll, scrolls the chips in their row, and keeps the tab and search in the address', async ({ page }, testInfo) => {
      await page.goto('/market')
      await expect(page.getByRole('heading', { level: 1, name: s.title })).toBeVisible()
      const all = page.getByRole('button', { name: s.all, exact: true })
      await expect(all).toBeVisible()
      expect(await noSidewaysScroll(page)).toBe(true)
      if (testInfo.project.name === 'phone') {
        // Nine chips do not fit 390 px: the row scrolls, the page does not.
        expect(await all.locator('..').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
      }
      await page.getByRole('tab', { name: s.saved }).click()
      await expect(page).toHaveURL(/\/market\?tab=saved$/)
      await page.getByRole('searchbox', { name: s.search }).fill('react')
      await expect(page).toHaveURL(/\/market\?q=react&tab=saved$/)
      expect(await noSidewaysScroll(page)).toBe(true)
    })
  })
}
