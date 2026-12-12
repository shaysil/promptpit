// The code viewer (SPEC §6.5.4) and the live-app viewer (§6.5.5) over the seeded database, with GitHub answered from the recorded server fixtures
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

/** Seeded link post about mdn/dom-examples (GitHub Pages, embeddable) and prompt post about vercel/next.js (X-Frame-Options: DENY). */
const PAGES_POST = 'p-14'
const BLOCKED_POST = 'p-31'
const PAGES_URL = 'https://mdn.github.io/dom-examples/'

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`live-app viewer (${lang})`, () => {
    test.use({ lang })

    test('frames an embeddable site, reloads it, goes full screen and closes with Back', async ({ page }) => {
      // The framed site is stubbed: no test depends on the network.
      await page.route(`${PAGES_URL}**`, (route) =>
        route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Live fixture</title><h1>Live fixture</h1>' }),
      )
      await page.goto(`/p/${PAGES_POST}`)
      const card = page.locator('[data-slot="post-card"]')
      await card.getByRole('button', { name: t.repo.openLive }).click()

      await expect(page).toHaveURL(new RegExp(`[?&]view=live&post=${PAGES_POST}(&|$)`))
      const viewer = page.locator('[data-slot="live-viewer"]')
      await expect(viewer).toBeVisible()
      const frame = viewer.locator('iframe')
      await expect(frame).toHaveAttribute('src', PAGES_URL)
      await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals')
      await expect(frame).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
      await expect(page.frameLocator('iframe[title]').getByRole('heading', { name: 'Live fixture' })).toBeVisible()
      await expect(viewer.getByText(PAGES_URL, { exact: true })).toHaveAttribute('dir', 'ltr')
      await expect(viewer.getByRole('link', { name: t.live.openInNewTab })).toHaveAttribute('href', PAGES_URL)

      // Reload remounts the frame: the stub is asked again.
      let loads = 0
      await page.route(`${PAGES_URL}**`, (route) => {
        loads += 1
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><h1>Live fixture</h1>' })
      })
      await viewer.getByRole('button', { name: t.live.reload }).click()
      await expect.poll(() => loads).toBeGreaterThan(0)

      // Full screen covers the whole viewport.
      const size = page.viewportSize()!
      await viewer.getByRole('button', { name: t.live.fullScreen }).click()
      await expect(viewer).toHaveAttribute('data-mode', 'full')
      await expect.poll(async () => (await viewer.boundingBox())?.width).toBe(size.width)
      await expect.poll(async () => (await viewer.boundingBox())?.height).toBe(size.height)
      await viewer.getByRole('button', { name: t.live.exitFullScreen }).click()
      await expect(viewer).toHaveAttribute('data-mode', 'window')

      await page.goBack()
      await expect(viewer).toBeHidden()
      await expect(page).not.toHaveURL(/view=live/)
      await expect(page).toHaveURL(new RegExp(`/p/${PAGES_POST}$`))
    })

    test('a site that forbids framing shows the message and Open in new tab', async ({ page }) => {
      await page.goto(`/p/${BLOCKED_POST}`)
      await page.locator('[data-slot="post-card"]').getByRole('button', { name: t.repo.openAppLabel }).click()

      await expect(page).toHaveURL(new RegExp(`[?&]view=live&post=${BLOCKED_POST}(&|$)`))
      const viewer = page.locator('[data-slot="live-viewer"]')
      await expect(viewer.getByText(t.live.blocked)).toBeVisible()
      await expect(viewer.locator('iframe')).toHaveCount(0)
      const link = viewer.getByRole('link', { name: t.live.openInNewTab })
      await expect(link).toHaveAttribute('href', 'https://nextjs.org')
      await expect(link).toHaveAttribute('target', '_blank')

      await viewer.getByRole('button', { name: t.common.close }).click()
      await expect(viewer).toBeHidden()
      await expect(page).not.toHaveURL(/view=live/)
    })
  })
}
