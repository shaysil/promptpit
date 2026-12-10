// The post page (SPEC §6.4.3, CLEAN-PASS §5) over the seeded database. The post this spec writes is the admin's and is
// deleted again, so the home spec's Friends tab is not touched.
import type { Page } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

const card = (page: Page) => page.locator('[data-slot="post-card"]')
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

const OUTPUT = [
  '## Plan',
  '',
  '| Step | File | Why it is needed |',
  '|---|---|---|',
  '| 1 | `src/features/very/long/path/to/a/component/that/does/not/wrap.tsx` | so the table is wider than a phone |',
  '',
  '- **first** item',
].join('\n')

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`post page (${lang})`, () => {
    test.use({ lang })

    test('opens from home, shows the whole post and goes back', async ({ page }) => {
      await page.goto('/')
      await page.locator('main [data-slot="post-card"]').first().getByRole('link', { name: t.postCard.comment, exact: true }).click()
      await expect(page).toHaveURL(/\/p\/[^/?#]+$/)
      // The URL changes before the lazy post page replaces home, so wait for its Back link first.
      const back = page.getByRole('link', { name: t.common.back, exact: true })
      await expect(back).toBeVisible()
      await expect(card(page)).toBeVisible()
      await back.click()
      await expect(page).toHaveURL(/\/$/)
    })

    test('a long prompt is whole, and each text has its own direction', async ({ page }, testInfo) => {
      await page.goto('/p/p-35')
      const prompt = card(page).locator('[data-slot="prompt-block"] p')
      await expect(prompt).toHaveCSS('direction', 'ltr')
      expect(await prompt.evaluate((el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth)).toBe(true)
      expect((await card(page).boundingBox())!.width).toBeLessThanOrEqual(720)
      expect(await noSidewaysScroll(page)).toBe(true)

      await page.goto('/p/p-32')
      await expect(card(page).locator(':scope > div > p').first()).toHaveCSS('direction', 'rtl')
      if (testInfo.project.name === 'phone') expect(await smallTargets(page)).toEqual([])
    })

    test('a video loads nothing from the provider until play', async ({ page }) => {
      await page.route(/vimeo\.com/, (route) => route.fulfill({ body: '' }))
      await page.goto('/p/p-23')
      await expect(card(page).locator('iframe')).toHaveCount(0)
      await card(page).getByRole('button', { name: t.video.play.replace('{{title}}', t.video.title.replace('{{provider}}', 'Vimeo')) }).click()
      await expect(card(page).locator('iframe')).toHaveAttribute('src', /^https:\/\/player\.vimeo\.com\/video\/1084537\?dnt=1/)
    })

    test('adds and deletes a comment, and likes and unlikes', async ({ page }) => {
      await page.goto('/p/p-01')
      await expect(card(page).locator('[data-slot="comment"]')).toHaveCount(3)
      await expect(card(page).getByRole('button', { name: t.post.more })).toHaveCount(0)

      const text = `Nice one ${lang} ${Date.now()}`
      await card(page).getByRole('textbox', { name: t.comments.field }).fill(text)
      await card(page).getByRole('button', { name: t.comments.send, exact: true }).click()
      const mine = card(page).locator('[data-slot="comment"]', { hasText: text })
      await expect(mine).toBeVisible()
      await mine.getByRole('button').click()
      await page.getByRole('dialog').getByRole('button', { name: t.common.delete, exact: true }).click()
      await expect(mine).toHaveCount(0)

      const like = card(page).locator('button[aria-pressed]')
      await expect(like).toHaveAttribute('aria-pressed', 'false')
      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'true')
      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'false')
    })

    test('a missing post says so', async ({ page }) => {
      await page.goto('/p/no-such-post')
      await expect(page.getByText(t.post.notFound)).toBeVisible()
    })

    test.describe('as the author', () => {
      test.use({ account: 'admin' })

      test('renders Markdown output with a table that scrolls inside its block, then deletes the post', async ({ page }) => {
        await page.goto('/')
        const id = await page.evaluate(async (output) => {
          const response = await fetch('/api/data/posts', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ type: 'prompt', prompt: 'Plan this feature.', model: 'Claude', output }),
          })
          return ((await response.json()) as { data: { id: string } }).data.id
        }, OUTPUT)
        await page.goto(`/p/${id}`)
        const output = card(page).locator('[data-slot="output-block"]')
        await expect(output.getByRole('table')).toBeVisible()
        await expect(output).not.toContainText('|---')
        await expect(output.locator('code')).toHaveCSS('direction', 'ltr')
        expect(await noSidewaysScroll(page)).toBe(true)

        await card(page).getByRole('button', { name: t.post.more }).click()
        await page.getByRole('menuitem', { name: t.post.delete }).click()
        await page.getByRole('dialog').getByRole('button', { name: t.common.delete, exact: true }).click()
        await expect(page).toHaveURL(/\/$/)
        await page.goto(`/p/${id}`)
        await expect(page.getByText(t.post.notFound)).toBeVisible()
      })

      test('edits and then deletes their post from the feed, staying on it', async ({ page }, testInfo) => {
        await page.goto('/')
        const prompt = `Edit me ${lang} ${testInfo.project.name} ${Date.now()}`
        const id = await page.evaluate(async (text) => {
          const response = await fetch('/api/data/posts', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ type: 'prompt', prompt: text, model: 'Claude' }),
          })
          return ((await response.json()) as { data: { id: string } }).data.id
        }, prompt)
        try {
          await page.reload()
          const mine = card(page).filter({ hasText: prompt })
          const more = mine.getByRole('button', { name: t.post.more })
          const dialog = page.getByRole('dialog', { name: t.post.edit })
          const caption = dialog.getByRole('textbox', { name: t.composer.caption.optional })
          const edit = async () => {
            await more.click()
            await page.getByRole('menuitem', { name: t.post.edit }).click()
            await expect(caption).toBeFocused()
          }

          // Back closes the dialog and stays on the feed (SPEC §6.1), and focus returns to the menu button.
          await edit()
          await page.goBack()
          await expect(dialog).toHaveCount(0)
          await expect(page).toHaveURL(/\/$/)
          await expect(more).toBeFocused()

          await edit()
          await expect(dialog.getByRole('textbox', { name: t.composer.prompt.label })).toHaveCSS('direction', 'ltr')
          expect(await noSidewaysScroll(page)).toBe(true)
          // Measured once the dialog has finished zooming in: part-way, its 44 px buttons read smaller.
          await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
          if (testInfo.project.name === 'phone') expect(await smallTargets(page)).toEqual([])
          await caption.fill('A better caption')
          await dialog.getByRole('button', { name: t.common.save, exact: true }).click()
          await expect(dialog).toHaveCount(0)
          await expect(mine).toContainText('A better caption')
          await expect(mine.getByText(t.post.edited, { exact: true })).toBeVisible()
          await page.reload()
          await expect(mine).toContainText('A better caption')
          await expect(mine.getByText(t.post.edited, { exact: true })).toBeVisible()

          await more.click()
          await page.getByRole('menuitem', { name: t.post.delete }).click()
          await page.getByRole('dialog').getByRole('button', { name: t.common.delete, exact: true }).click()
          await expect(mine).toHaveCount(0)
          await expect(page.getByRole('list', { name: t.feed.postsLabel })).toBeFocused()
          await expect(page).toHaveURL(/\/$/)
        } finally {
          await page.evaluate((postId) => fetch(`/api/data/posts/${postId}`, { method: 'DELETE' }), id)
        }
      })
    })
  })
}
