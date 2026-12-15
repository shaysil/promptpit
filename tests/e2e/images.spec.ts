// Image posts end to end (PLAN IM.22, IM-spec §1 and §3), on the phone (390 px) and desktop (1280 px) projects, in English
// and Hebrew, over the seeded database and the `-dev` bucket (set PP_E2E_S3=1, see image-helpers.ts): a post with two
// images and their descriptions, the feed, the viewer that Back closes, and a discarded draft whose upload is deleted.
// Each test makes its own person (the `people` fixture): the upload rate limit and the quota are per person, and the shared
// member's belong to composer-images. A post a test makes is deleted again by its author (the server deletes its images too).
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'
import { bucketReady, expectLoaded, fixture, needsBucket, noSidewaysScroll, openImageComposer, trackPosts } from './image-helpers.ts'

// The browser's own scrollbars, which headless Chromium hides: a page that scrolls has a strip that a fixed overlay does not cover.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`images (${lang})`, () => {
    test.skip(!bucketReady, needsBucket)
    test.use({ lang })

    test('a post with two described images shows in the feed, opens in the viewer, and Back closes the viewer', async ({ people }, testInfo) => {
      test.slow()
      const [me] = await people('images', 1)
      const page = me!.page
      const created = trackPosts(page)
      try {
        const form = await openImageComposer(page, testInfo, t)
        const caption = `e2e viewer ${lang} ${Date.now()}`
        // The description is the author's own text: its direction comes from its letters, not from the language of the screen.
        const alts = lang === 'he' ? ['תמונה ראשונה', 'תמונה שנייה'] : ['First picture', 'Second picture']
        const textDir = lang === 'he' ? 'rtl' : 'ltr'
        await form.getByRole('combobox', { name: t.composer.caption.optional }).fill(caption)
        await form.locator('input[type="file"]').setInputFiles([fixture('rotated-gps.jpg'), fixture('one-frame.gif')])
        await expect(form.getByRole('listitem')).toHaveCount(2)
        for (const [index, alt] of alts.entries()) {
          // Add description turns into the field, so the first button left belongs to the next image.
          await form.getByRole('button', { name: t.composer.images.addDescription }).first().click()
          await form.getByRole('textbox', { name: t.composer.images.description.replace('{{index}}', String(index + 1)) }).fill(alt)
        }
        const post = form.getByRole('button', { name: t.composer.post, exact: true })
        await expect(post).toBeEnabled({ timeout: 30_000 })
        await post.click()
        await expect(page.getByText(t.composer.posted, { exact: true })).toBeVisible()

        const card = page.locator('main [data-slot="post-card"]', { hasText: caption })
        await expect(card).toHaveCount(1)
        const grid = card.locator('[data-slot="image-grid"]')
        await expect(grid).toHaveAttribute('data-layout', 'pair')
        for (const alt of alts) {
          const image = grid.locator(`img[alt="${alt}"]`)
          await expect(image).toBeVisible()
          await expect(image).toHaveAttribute('dir', textDir)
        }
        await expectLoaded(grid.locator('img'))
        // Both pictures are in the page and inside the card: no sideways scroll, at 390 px or at 1280.
        expect(await noSidewaysScroll(page)).toBe(true)
        const cardBox = (await card.boundingBox())!
        const gridBox = (await grid.boundingBox())!
        expect(gridBox.x).toBeGreaterThanOrEqual(cardBox.x - 1)
        expect(gridBox.x + gridBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1)

        // The second picture opens the viewer on it; the address names the overlay, so Back closes it.
        const feedUrl = page.url()
        // A long page, as a real feed is: its scrollbar would leave a strip beside the viewer (checked below).
        await page.addStyleTag({ content: 'body { min-height: 4000px }' })
        await page.evaluate(() => window.scrollTo(0, 150))
        const before = await page.evaluate(() => ({ y: window.scrollY, client: document.documentElement.clientWidth }))
        await card.getByRole('button', { name: alts[1]! }).click()
        const viewer = page.getByRole('dialog', { name: t.media.viewer.title })
        await expect(viewer).toBeVisible()
        await expect(page).toHaveURL(/[?&]view=image/)
        const counter = (index: number) => t.media.viewer.counter.replace('{{index}}', String(index)).replace('{{total}}', '2')
        await expect(viewer.getByText(counter(2), { exact: true })).toBeVisible()
        await expect(viewer.getByText(alts[1]!, { exact: true })).toBeVisible()
        await expect(viewer.getByText(alts[1]!, { exact: true })).toHaveAttribute('dir', textDir)
        await expect(viewer.locator(`img[alt="${alts[1]}"]`)).toBeVisible()
        await expectLoaded(viewer.locator(`img[alt="${alts[1]}"]`))
        // It covers the whole screen: no strip of the page's scrollbar beside it (IM + RC gate), and the picture sits clear of the
        // zoom button and, from 640 px, of the arrows.
        const frame = await viewer.evaluate((el) => ({ right: el.getBoundingClientRect().right, inner: window.innerWidth, client: document.documentElement.clientWidth }))
        expect(frame.right).toBe(frame.inner)
        expect(frame.client).toBe(frame.inner)
        const picture = (await viewer.locator(`img[alt="${alts[1]}"]`).boundingBox())!
        const zoom = (await viewer.getByRole('button', { name: t.media.viewer.zoomIn }).boundingBox())!
        expect(picture.y + picture.height).toBeLessThanOrEqual(zoom.y)
        if (testInfo.project.name === 'desktop') {
          // Previous is at the right in Hebrew: left and right, not previous and next.
          const [left, right] = (
            await Promise.all([t.media.viewer.previous, t.media.viewer.next].map((name) => viewer.getByRole('button', { name }).boundingBox()))
          )
            .map((box) => box!)
            .sort((a, b) => a.x - b.x)
          expect(picture.x).toBeGreaterThanOrEqual(left!.x + left!.width)
          expect(picture.x + picture.width).toBeLessThanOrEqual(right!.x)
        }
        // The arrows move through the pictures; the description under the picture follows.
        await viewer.getByRole('button', { name: t.media.viewer.previous }).click()
        await expect(viewer.getByText(counter(1), { exact: true })).toBeVisible()
        await expect(viewer.getByText(alts[0]!, { exact: true })).toBeVisible()
        await expect(viewer.getByText(alts[0]!, { exact: true })).toHaveAttribute('dir', textDir)
        await expectLoaded(viewer.locator(`img[alt="${alts[0]}"]`))
        expect(await noSidewaysScroll(page)).toBe(true)

        await page.goBack()
        await expect(viewer).toHaveCount(0)
        await expect(page).toHaveURL(feedUrl)
        // The page is as it was: the same scroll position, and the scrollbar is back (no jump of the layout).
        expect(await page.evaluate(() => ({ y: window.scrollY, client: document.documentElement.clientWidth }))).toEqual(before)
        // The focus went back to the picture that was tapped.
        await expect(card.getByRole('button', { name: alts[1]! })).toBeFocused()
      } finally {
        await created.cleanup()
      }
    })

    test('discarding a draft with an upload deletes the upload: its address answers 404 afterwards', async ({ people }, testInfo) => {
      test.slow()
      const [me] = await people('discard', 1)
      const page = me!.page
      const uploaded = page.waitForResponse(
        (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/data/media/uploads',
      )
      const form = await openImageComposer(page, testInfo, t)
      await form.getByRole('combobox', { name: t.composer.caption.optional }).fill(`e2e discard ${lang} ${Date.now()}`)
      await form.locator('input[type="file"]').setInputFiles(fixture('rotated-gps.jpg'))
      const mediaId = ((await (await uploaded).json()) as { data: { mediaId: string } }).data.mediaId
      // Post turns on when the upload is done and checked.
      await expect(form.getByRole('button', { name: t.composer.post, exact: true })).toBeEnabled({ timeout: 30_000 })
      // The owner's own pending image answers with a redirect to the bucket.
      const owner = await page.request.get(`/api/data/media/${mediaId}`, { maxRedirects: 0 })
      expect(owner.status()).toBe(302)

      await form.getByRole('button', { name: t.composer.draft.discard, exact: true }).click()
      const confirm = page.getByRole('dialog', { name: t.composer.draft.discardTitle })
      await confirm.getByRole('button', { name: t.composer.draft.discardConfirm, exact: true }).click()
      await expect(confirm).toHaveCount(0)
      // The deletion is sent in the background: poll for it.
      await expect
        .poll(async () => (await page.request.get(`/api/data/media/${mediaId}`, { maxRedirects: 0 })).status(), { timeout: 15_000 })
        .toBe(404)
      expect(await noSidewaysScroll(page)).toBe(true)
    })
  })
}
