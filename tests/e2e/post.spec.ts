// The post page (SPEC §6.4.3, CLEAN-PASS §5) over the seeded database. The post this spec writes is the admin's and is
// deleted again, so the home spec's Friends tab is not touched.
import type { Page, Request } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

const card = (page: Page) => page.locator('[data-slot="post-card"]')
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

/** Seeded posts with two comments each, one per project and language (no other spec touches them). */
const COMMENT_POSTS: Record<string, string> = { 'phone-en': 'p-03', 'phone-he': 'p-05', 'desktop-en': 'p-07', 'desktop-he': 'p-08' }
/** Starts every comment this spec writes, so a run that stopped half way can clean up after itself. */
const MARK = 'E2E comment'
/** Deletes the signed-in member's comments from this spec on `postId`. */
const removeMyComments = (page: Page, postId: string) =>
  page.evaluate(
    async ({ postId, mark }) => {
      const response = await fetch(`/api/data/posts/${postId}/comments`)
      const { data } = (await response.json()) as { data: { id: string; body: string }[] }
      await Promise.all(
        data.filter((c) => c.body.startsWith(mark)).map((c) => fetch(`/api/data/comments/${c.id}`, { method: 'DELETE' })),
      )
    },
    { postId, mark: MARK },
  )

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

    test('adds, edits and deletes a comment, and likes and unlikes', async ({ page }, testInfo) => {
      // Four full app loads (each fetches the dev server's modules again, 1.5 to 8 s on the test machine) and two
      // settled like rounds: alone it took 25 to 27 s of the default 30 s, and timed out with the other specs running.
      test.slow()
      // Each project and language comments on its own seeded post (two comments each), so parallel runs never count
      // each other's comment.
      const postId = COMMENT_POSTS[`${testInfo.project.name}-${lang}`]!
      await page.goto(`/p/${postId}`)
      await removeMyComments(page, postId)
      await page.reload()
      const comments = card(page).locator('[data-slot="comment"]')
      await expect(comments).toHaveCount(2)
      // Another person's post still has the menu, with only "Send in a message" (RC.18).
      await expect(card(page).getByRole('button', { name: t.post.more })).toHaveCount(1)
      await card(page).getByRole('button', { name: t.post.more }).click()
      await expect(page.getByRole('menuitem')).toHaveText([t.post.share])
      await page.keyboard.press('Escape')

      try {
        const text = `${MARK} ${lang} ${Date.now()}`
        await card(page).getByRole('combobox', { name: t.comments.field }).fill(text)
        await card(page).getByRole('button', { name: t.comments.send, exact: true }).click()
        // Every comment, oldest first: the new one is last.
        await expect(comments).toHaveCount(3)
        await expect(comments.last()).toContainText(text)
        const mine = comments.last()
        await expect(mine.getByText(t.comments.edited, { exact: true })).toHaveCount(0)

        await mine.getByRole('button', { name: t.comments.edit, exact: true }).click()
        const editField = mine.getByRole('combobox', { name: t.comments.editField, exact: true })
        await expect(editField).toBeFocused()
        await expect(editField).toHaveValue(text)
        if (testInfo.project.name === 'phone') expect(await smallTargets(page)).toEqual([])
        const better = `${text} ${lang === 'he' ? 'ערוך' : 'edited'}`
        await editField.fill(better)
        await mine.getByRole('button', { name: t.common.save, exact: true }).click()
        await expect(editField).toHaveCount(0)
        await expect(mine).toContainText(better)
        await expect(mine.getByText(t.comments.edited, { exact: true })).toBeVisible()
        await expect(mine.getByRole('button', { name: t.comments.edit, exact: true })).toBeFocused()
        await page.reload()
        await expect(comments).toHaveCount(3)
        await expect(mine).toContainText(better)
        await expect(mine.getByText(t.comments.edited, { exact: true })).toBeVisible()

        await mine.getByRole('button', { name: t.comments.delete.split('{{name}}')[0]! }).click()
        await page.getByRole('dialog').getByRole('button', { name: t.common.delete, exact: true }).click()
        await expect(comments).toHaveCount(2)
        await expect(card(page)).not.toContainText(better)
      } finally {
        await removeMyComments(page, postId)
      }

      const like = card(page).locator('[data-slot="action-bar"] button[aria-pressed]')
      const isLike = (r: Request) => r.url().endsWith(`/posts/${postId}/like`) && r.method() !== 'GET'
      let inFlight = 0
      page.on('request', (r) => void (isLike(r) && inFlight++))
      page.on('requestfinished', (r) => void (isLike(r) && inFlight--))
      page.on('requestfailed', (r) => void (isLike(r) && inFlight--))
      // The taps do not wait for the server (the last tap wins); then the server must agree, also after a reload.
      const settled = async (liked: boolean, reload = true) => {
        await expect(like).toHaveAttribute('aria-pressed', String(liked))
        await expect.poll(() => inFlight).toBe(0)
        if (!reload) return
        await page.reload()
        await expect(like).toHaveAttribute('aria-pressed', String(liked))
      }
      await expect(like).toHaveAttribute('aria-pressed', /^(true|false)$/)
      // A run that stopped half way left the like in place: start from no like.
      if ((await like.getAttribute('aria-pressed')) === 'true') {
        await like.click()
        await settled(false, false)
      }
      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'true')
      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'false')
      await settled(false, false)
      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'true')
      await like.click()
      await like.click()
      await settled(true)
      await like.click()
      await settled(false)
    })

    test('a missing post says so', async ({ page }) => {
      await page.goto('/p/no-such-post')
      await expect(page.getByText(t.post.notFound)).toBeVisible()
    })

    test.describe('as the author', () => {
      test.use({ account: 'admin' })

      test('renders Markdown output with a table that scrolls inside its block, then deletes the post', async ({ page }) => {
        // Two full app loads (a post made through the API, then its page) and the delete dialog: alone it took 25 to 29 s of
        // the default 30 s on the test machine, so it timed out at the last check (the same budget as the two flows below).
        test.slow()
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
        // Three full app loads (each fetches the dev server's modules again, 1.4 to 8.5 s on the test machine) and two
        // dialog rounds: alone it took 20 to 29 s of the default 30 s, so under load it timed out while waiting for the
        // caption's focus, which the app gives in under 2 s (FIX.SWEEP).
        test.slow()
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
          const caption = dialog.getByRole('combobox', { name: t.composer.caption.optional })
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
