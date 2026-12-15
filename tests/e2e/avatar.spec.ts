// The profile photo end to end (PLAN IM.22, IM-spec §2) on the phone (390 px) and desktop (1280 px) projects, in English and
// Hebrew, over the `-dev` bucket (PP_E2E_S3=1, see image-helpers.ts): pick, crop and save a photo, change it, remove it.
// The person is made for the test (the `people` fixture); a removed or replaced photo is deleted from the bucket by the server.
import type { Page } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'
import { bucketReady, expectLoaded, fixture, needsBucket, noSidewaysScroll } from './image-helpers.ts'

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`avatar (${lang})`, () => {
    test.skip(!bucketReady, needsBucket)
    test.use({ lang })

    const status = async (page: Page, path: string) => (await page.request.get(path, { maxRedirects: 0 })).status()

    test('picks and crops a photo, changes it, then removes it', async ({ people }, testInfo) => {
      test.slow()
      const [me] = await people('avatar', 1)
      const page = me!.page
      await page.goto('/settings#profile')
      const field = page.locator('[data-slot="avatar-field"]')
      await expect(field).toBeVisible()
      // No photo yet: initials, and no Remove photo.
      await expect(field.getByRole('button', { name: t.settings.photo.remove, exact: true })).toHaveCount(0)
      const photoImg = field.locator('[data-slot="avatar"] img')
      await expect(photoImg).toHaveCount(0)

      // The header's photo (the phone's top bar has none).
      const header = testInfo.project.name === 'desktop' ? page.getByRole('banner').locator('[data-slot="avatar"] img') : null

      // Picks a file and saves it. Done when the crop is closed and the photo has a new address (the toast of an earlier pick
      // may still be on the screen, so it is not the signal), then the newest toast says so.
      const pick = async (file: string, previous: string | null) => {
        await field.locator('input[type="file"]').setInputFiles(fixture(file))
        const crop = page.getByRole('dialog', { name: t.settings.photo.crop.title })
        await expect(crop).toBeVisible()
        const use = crop.getByRole('button', { name: t.settings.photo.crop.use, exact: true })
        // Use photo turns on when the picture has loaded in the crop.
        await expect(use).not.toHaveAttribute('aria-disabled', 'true')
        expect(await noSidewaysScroll(page)).toBe(true)
        await use.click()
        await expect(crop).toHaveCount(0, { timeout: 30_000 })
        await expect(photoImg).toHaveCount(1, { timeout: 30_000 })
        if (previous) await expect(photoImg).not.toHaveAttribute('src', previous, { timeout: 30_000 })
        await expect(page.getByText(t.settings.photo.updated, { exact: true }).last()).toBeVisible()
        const src = (await photoImg.getAttribute('src'))!
        expect(src).toMatch(/^\/api\/data\/media\/[\w-]+$/)
        await expectLoaded(photoImg)
        if (header) {
          await expect(header).toHaveAttribute('src', src)
          await expectLoaded(header)
        }
        expect(await noSidewaysScroll(page)).toBe(true)
        return src
      }

      const first = await pick('rotated-gps.jpg', null)
      expect(await status(page, first)).toBe(302)
      await expect(field.getByRole('button', { name: t.settings.photo.remove, exact: true })).toBeVisible()

      // Change: a new photo has a new id, and the old one is deleted.
      const second = await pick('one-frame.gif', first)
      expect(second).not.toBe(first)
      expect(await status(page, second)).toBe(302)
      await expect.poll(() => status(page, first), { timeout: 15_000 }).toBe(404)

      // Remove: it asks first, then the photo goes.
      await field.getByRole('button', { name: t.settings.photo.remove, exact: true }).click()
      const confirm = page.getByRole('dialog', { name: t.settings.photo.removeTitle })
      await expect(confirm).toBeVisible()
      await confirm.getByRole('button', { name: t.settings.photo.remove, exact: true }).click()
      await expect(page.getByText(t.settings.photo.removed, { exact: true })).toBeVisible()
      await expect(field.getByRole('button', { name: t.settings.photo.remove, exact: true })).toHaveCount(0)
      await expect(photoImg).toHaveCount(0)
      if (header) await expect(header).toHaveCount(0)
      await expect.poll(() => status(page, second), { timeout: 15_000 }).toBe(404)
      // A reload shows the initials: the photo is gone from the profile, not only from the screen.
      await page.reload()
      await expect(field.getByRole('button', { name: t.settings.photo.change, exact: true })).toBeVisible()
      await expect(field.locator('[data-slot="avatar"] img')).toHaveCount(0)
      expect(await noSidewaysScroll(page)).toBe(true)
    })
  })
}
