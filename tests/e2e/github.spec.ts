// The code viewer (SPEC §6.5.4) over the seeded database, with GitHub answered from the recorded server fixtures
// (`PP_GITHUB_FIXTURES=1`, api/_lib/github-fixtures.ts), on the phone (390 px) and desktop (1280 px) projects in English
// and Hebrew. It only reads, so runs in parallel do not meet.
import type { Page } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'

/** The seeded link post about vitejs/vite (api/_db/seed/posts.ts). */
const POST = 'p-19'
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`code viewer (${lang})`, () => {
    test.use({ lang })

    test('opens from a post, shows the README, browses the tree, opens a file and closes with Back', async ({ page }, testInfo) => {
      const phone = testInfo.project.name === 'phone'
      await page.goto(`/p/${POST}`)
      const card = page.locator('[data-slot="post-card"]')
      await card.getByRole('button', { name: t.repo.viewCode }).click()

      await expect(page).toHaveURL(new RegExp(`[?&]view=code&post=${POST}(&|$)`))
      const viewer = page.locator('[data-slot="code-viewer"]')
      await expect(viewer).toBeVisible()
      await expect(viewer.getByText('vitejs/vite', { exact: true })).toHaveAttribute('dir', 'ltr')
      await expect(viewer.locator('[data-slot="readme"]')).toBeVisible()
      await expect(viewer.getByRole('link', { name: t.repo.openOnGitHub })).toHaveAttribute('href', 'https://github.com/vitejs/vite')

      // On a phone the tree is a drawer; from 640 px it sits beside the content.
      if (phone) await viewer.getByRole('button', { name: t.code.showFiles }).click()
      const files = page.getByRole('navigation', { name: t.code.files })
      await expect(files).toBeVisible()

      const folder = files.getByRole('button', { name: '.github' })
      await expect(folder).toHaveAttribute('aria-expanded', 'false')
      await folder.click()
      await expect(folder).toHaveAttribute('aria-expanded', 'true')

      const file = files.getByRole('button', { name: 'oxlint.config.ts' })
      await expect(file.locator('[dir="ltr"]')).toHaveText('oxlint.config.ts')
      await file.click()
      if (phone) await expect(files).toBeHidden()
      const code = viewer.locator('[data-slot="code"]')
      await expect(code).toBeVisible()
      await expect(code).toHaveAttribute('dir', 'ltr')
      await expect(code).toContainText('oxlint.config.ts (recorded fixture')
      await expect(viewer.getByRole('region', { name: 'oxlint.config.ts' })).toBeVisible()
      expect(await noSidewaysScroll(page)).toBe(true)

      await page.goBack()
      await expect(viewer).toBeHidden()
      await expect(page).not.toHaveURL(/view=code/)
      await expect(page).toHaveURL(new RegExp(`/p/${POST}$`))
    })
  })
}
