// The Code post (MK.17, MK-spec Testing): composed and listed from the composer with a Hebrew tag, then copied by someone else:
// Copy code puts the stored text on the clipboard and adds one "used", and a second copy by the same person adds nothing.
// English and Hebrew, phone and desktop. Every test makes its own people (see `people` in fixtures.ts).
import { expect, test } from './fixtures.ts'
import { CODE, LANGS, WORD, card, digits, listCodePost, openComposer } from './market-helpers.ts'

for (const [lang, t] of LANGS) {
  test.describe(`the Code post (${lang})`, () => {
    test.use({ lang })

    test('is composed with a listing and a Hebrew tag, posted, and shown in My listings and on its page with the market panel', async ({ people }, testInfo) => {
      test.slow()
      const [ann] = await people('mk-cp', 1)
      const title = `${WORD} ${ann!.handle}`
      const tag = `${WORD}-${digits()}`
      const form = await openComposer(ann!.page, testInfo, t)
      await form.getByRole('button', { name: t.composer.type.code, exact: true }).click()
      // The code keeps its indentation and its Hebrew comment as typed.
      await form.getByRole('textbox', { name: t.composer.code.label }).fill(CODE)
      await form.getByRole('switch').click()
      await form.getByLabel(t.composer.listing.title).fill(title)
      await form.getByLabel(t.composer.listing.category).selectOption('code_snippets')
      // A tag is added with Enter; the chip shows it with a remove button.
      await form.getByRole('combobox', { name: t.composer.listing.tags }).fill(tag)
      await form.getByRole('combobox', { name: t.composer.listing.tags }).press('Enter')
      await expect(form.getByRole('button', { name: t.composer.listing.removeTag.replace('{{tag}}', tag) })).toBeVisible()
      await form.getByRole('button', { name: t.composer.post, exact: true }).click()
      await expect(ann!.page.getByText(t.composer.posted, { exact: true })).toBeVisible()

      // The listing is under My listings, with its Hebrew tag; its card opens the post page.
      await ann!.page.goto('/market?tab=mine')
      const mine = card(ann!.page, title)
      await expect(mine).toBeVisible()
      await expect(mine.getByRole('link', { name: t.market.panel.tag.replace('{{tag}}', tag) })).toBeVisible()
      await mine.getByRole('link', { name: title, exact: true }).click()
      const panel = ann!.page.locator('[data-slot="market-panel"]')
      await expect(panel.getByRole('heading', { name: title })).toBeVisible()
      await expect(panel.getByText(t.market.category.code_snippets, { exact: true })).toBeVisible()
      // The author copies her own code (the primary action) but cannot save it.
      await expect(panel.getByRole('button', { name: t.postCard.code.copy, exact: true })).toBeVisible()
      await expect(panel.getByRole('button', { name: t.market.panel.save, exact: true })).toHaveCount(0)
      await expect(ann!.page.locator('[data-slot="code-block"]').getByText('clearTimeout(timer)')).toBeVisible()
    })

    test('Copy code copies the stored text and adds one used; a second copy by the same person adds nothing', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('mk-cp-copy', 2)
      const { id } = await listCodePost(ann!)
      await bo!.context.grantPermissions(['clipboard-read', 'clipboard-write'])
      await bo!.page.goto(`/p/${id}`)
      const panel = bo!.page.locator('[data-slot="market-panel"]')
      await expect(panel.getByText(t.market.panel.used_other.replace('{{count}}', '0'))).toBeVisible({ timeout: 15_000 }) // the panel is a lazy chunk

      const copyCode = panel.getByRole('button', { name: t.postCard.code.copy, exact: true })
      const used = () => bo!.page.waitForResponse((r) => r.url().endsWith(`/api/data/listings/${id}/use`) && r.request().method() === 'POST')
      const first = used()
      await copyCode.click()
      expect((await first).ok()).toBe(true)
      // The text on the clipboard is exactly the stored code (the Windows clipboard turns each line break into CR LF; the app writes LF).
      expect((await bo!.page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n')).toBe(CODE)
      await expect(panel.getByRole('button', { name: t.postCard.code.copied, exact: true })).toBeVisible()
      await expect(panel.getByText(t.market.panel.used_one.replace('{{count}}', '1'))).toBeVisible()

      // The label goes back to Copy code after 2 s; a second copy is sent, and the person is still counted once.
      await expect(copyCode).toBeVisible()
      const second = used()
      await copyCode.click()
      expect((await second).ok()).toBe(true)
      await expect(panel.getByRole('button', { name: t.postCard.code.copied, exact: true })).toBeVisible()
      await bo!.page.reload()
      await expect(panel.getByText(t.market.panel.used_one.replace('{{count}}', '1'))).toBeVisible()
      const listing = await bo!.api.get(`/api/data/listings/${id}`)
      expect((await listing.json()).data.usedCount).toBe(1)
    })
  })
}
