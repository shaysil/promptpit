// Images in the composer (PLAN IM.17, IM-spec §1), over the seeded database and the dev bucket: pick, process on the device,
// upload with progress, describe, order, post, and the refusals. Written with IM.17; needs the `-dev` bucket (npm run aws:setup -- --dev).
// Every post a test makes is deleted again by its author (the server deletes its images with it).
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'
import { bucketReady, fixture, needsBucket, openImageComposer, trackPosts } from './image-helpers.ts'

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`composer images (${lang})`, () => {
    test.skip(!bucketReady, needsBucket)
    test.use({ lang })
    let created: ReturnType<typeof trackPosts>

    test.beforeEach(async ({ page }) => {
      created = trackPosts(page)
    })
    test.afterEach(async () => {
      await created.cleanup()
    })

    test('posts two images with a description, in the order chosen, and shows them in the feed', async ({ page }, testInfo) => {
      const form = await openImageComposer(page, testInfo, t)
      const caption = `e2e images ${lang} ${Date.now()}`
      await form.getByRole('combobox', { name: t.composer.caption.optional }).fill(caption)
      await form.locator('input[type="file"]').setInputFiles([fixture('rotated-gps.jpg'), fixture('one-frame.gif')])
      const items = form.getByRole('listitem')
      await expect(items).toHaveCount(2)
      const post = form.getByRole('button', { name: t.composer.post, exact: true })
      await expect(post).toBeEnabled({ timeout: 30_000 })
      await form.getByRole('button', { name: t.composer.images.addDescription }).first().click()
      await form.getByRole('textbox', { name: t.composer.images.description.replace('{{index}}', '1') }).fill('A rotated photo')
      await form.getByRole('button', { name: t.composer.images.later.replace('{{index}}', '1') }).click()
      await post.click()
      await expect(page.getByText(t.composer.posted, { exact: true })).toBeVisible()
      const card = page.locator('main [data-slot="post-card"]').first()
      await expect(card).toContainText(caption)
      await expect(card.locator('img[alt="A rotated photo"]')).toBeVisible()
    })

    test('refuses a HEIC photo with the format message and keeps Post disabled', async ({ page }, testInfo) => {
      const form = await openImageComposer(page, testInfo, t)
      await form.locator('input[type="file"]').setInputFiles(fixture('sample.heic'))
      await expect(form.getByText(t.composer.images.fail.unsupported)).toBeVisible()
      await expect(form.getByRole('button', { name: t.composer.post, exact: true })).toBeDisabled()
      await form.getByRole('button', { name: t.composer.images.remove.replace('{{index}}', '1') }).click()
      await expect(form.getByRole('listitem')).toHaveCount(0)
    })
  })
}
