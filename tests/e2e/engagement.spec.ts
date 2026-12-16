// Likes and the likers list (SPEC §6.7) over the seeded database. Each project and language likes its own seeded post
// (two likes each, nobody else's spec touches them), so runs in parallel never count each other's like.
import type { Page } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { ACCOUNTS } from './env.ts'
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

const POSTS: Record<string, string> = { 'phone-en': 'p-10', 'phone-he': 'p-13', 'desktop-en': 'p-18', 'desktop-he': 'p-28' }

const card = (page: Page) => page.locator('[data-slot="post-card"]')
/** The counts row's likers line: the heart circle (or, when someone reacted another way, the reaction stack) and the newest liker. */
const likersLine = (page: Page) => card(page).locator('button:has([data-slot="likers-heart"], [data-slot="reaction-stack"])')
/** The likers line's accessible name, with the bidi isolates taken out. */
const spoken = async (page: Page) => (await likersLine(page).getAttribute('aria-label'))?.replace(/[⁨⁩]/g, '')
/** What follows the name in a likers template: " and 1 other like this", " ועוד אחד". */
const after = (template: string, count: number) => template.split('{{name}}')[1]!.replace('{{count}}', String(count))

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`likes (${lang})`, () => {
    test.use({ lang })

    test('like and unlike update the count; the likers list opens from the line and closes with Back', async ({ page }, testInfo) => {
      const postId = POSTS[`${testInfo.project.name}-${lang}`]!
      await page.goto(`/p/${postId}`)
      // A seeded reaction other than a like turns the heart into the stack and "like this" into "reacted to this" (UX-spec §8.5).
      await expect(likersLine(page)).toBeVisible()
      const reacted = (await card(page).locator('[data-slot="reaction-stack"]').count()) > 0
      const names = (reacted ? t.postCard.reactors : t.postCard.likers) as typeof en.postCard.likers
      const one = names.others_one
      const two = lang === 'en' ? names.others_other : (names as typeof he.postCard.likers).others_two
      const like = card(page).getByRole('button', { name: t.postCard.like, exact: true })
      await expect(like).toHaveAttribute('aria-pressed', /^(true|false)$/)
      // A run that stopped half way left the like in place: start from the seeded two.
      if ((await like.getAttribute('aria-pressed')) === 'true') {
        await like.click()
        await expect(like).toHaveAttribute('aria-pressed', 'false')
      }
      await expect.poll(() => spoken(page)).toMatch(new RegExp(`${after(one, 1)}$`))

      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'true')
      // The newest liker is named: now that is me, and two others.
      await expect.poll(() => spoken(page)).toBe(two.replace('{{name}}', ACCOUNTS.member.name).replace('{{count}}', '2'))

      await likersLine(page).click()
      await expect(page).toHaveURL(new RegExp(`[?&]view=likers&post=${postId}`))
      const dialog = page.getByRole('dialog', { name: t.likers.title })
      await expect(dialog).toBeVisible()
      const rows = dialog.getByRole('listitem')
      await expect(rows).toHaveCount(3)
      // Newest first, and nothing to do about yourself.
      await expect(rows.first().getByRole('link')).toHaveText(ACCOUNTS.member.name)
      await expect(rows.first().getByRole('button')).toHaveCount(0)
      await expect(rows.nth(1).locator('[data-slot="friend-button"] button').first()).toBeVisible()
      if (testInfo.project.name === 'phone') expect(await smallTargets(page)).toEqual([])

      await page.goBack()
      await expect(dialog).toHaveCount(0)
      await expect(page).toHaveURL(new RegExp(`/p/${postId}$`))

      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'false')
      await expect.poll(() => spoken(page)).toMatch(new RegExp(`${after(one, 1)}$`))
      await expect.poll(() => spoken(page)).not.toContain(ACCOUNTS.member.name)
    })
  })
}
