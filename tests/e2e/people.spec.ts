// People over the seeded database (SPEC §6.8, §9, NETWORK §7), on the phone (390 px) and the desktop (1280 px) projects.
// The member's data is only read here: the profile and home specs count on it. Answering and sending is done by a new
// account per run. The "Act as" flow of PLAN M5.1 is not covered: that dev tool does not exist yet.
import type { Locator, Page } from '@playwright/test'
import { SEED_POSTS } from '../../api/_db/seed/posts.ts'
import { SEED_USERS } from '../../api/_db/seed/users.ts'
import { WELCOME_PACKAGE } from '../../api/_db/seed/welcome.ts'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { ACCOUNTS, E2E_ENV, PASSWORD } from './env.ts'
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

const nameOf = (handle: string) => SEED_USERS.find((u) => u.handle === handle)!.name
/** The newest seeded post of the person who sends the welcome request. */
const priyaPost = SEED_POSTS.filter((p) => p.authorId === WELCOME_PACKAGE.requestFrom).at(-1)!
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)
const box = async (locator: Locator) => (await locator.boundingBox())!

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`people (${lang})`, () => {
    test.use({ lang })

    const requests = (page: Page) => page.getByRole('region', { name: t.people.requests })
    const directory = (page: Page) => page.getByRole('list', { name: t.people.directory })
    const row = (list: Locator, handle: string) =>
      list.getByRole('listitem').filter({ has: list.page().getByRole('link', { name: nameOf(handle), exact: true }) })

    test('one centred column with the waiting request at the top', async ({ page }, testInfo) => {
      const phone = testInfo.project.name === 'phone'
      const width = page.viewportSize()!.width
      await page.goto('/people')
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
      await expect(page.getByRole('heading', { level: 1, name: t.people.title })).toBeVisible()

      const waiting = row(requests(page), 'priya-n')
      await expect(waiting.getByRole('button', { name: t.friend.accept })).toBeVisible()
      await expect(waiting.getByRole('button', { name: t.friend.decline })).toBeVisible()
      const search = page.getByRole('searchbox', { name: t.people.search })
      expect((await box(requests(page))).y).toBeLessThan((await box(search)).y)

      const maya = row(directory(page), 'maya-rosen')
      await expect(maya.getByRole('button', { name: t.friend.friends })).toBeVisible()
      await expect(maya.getByText('@maya-rosen')).toHaveCSS('direction', 'ltr')
      await expect(row(directory(page), 'ben-carter').getByRole('button', { name: t.friend.add })).toBeVisible()
      await expect(row(directory(page), 'priya-n')).toHaveCount(0)
      await expect(directory(page).getByRole('link', { name: ACCOUNTS.member.name, exact: true })).toHaveCount(0)

      const card = await box(maya.locator('[data-slot="card"]'))
      if (phone) {
        expect(card.x).toBe(0)
        expect(card.width).toBe(width)
        expect(await smallTargets(page)).toEqual([])
      } else {
        expect(card.width).toBe(760)
        expect(Math.abs(card.x - (width - card.x - card.width))).toBeLessThanOrEqual(1)
        // The friend button sits at the inline-end of the name.
        const [action, name] = [await box(maya.getByRole('button', { name: t.friend.friends })), await box(maya.getByRole('link'))]
        expect(lang === 'he' ? action.x < name.x : action.x > name.x).toBe(true)
      }
      expect(await noSidewaysScroll(page)).toBe(true)
    })

    test('search by name, nobody found, and a name opens the profile', async ({ page }) => {
      await page.goto('/people')
      const search = page.getByRole('searchbox', { name: t.people.search })
      await search.fill('OMAR had')
      await expect(directory(page).getByRole('listitem')).toHaveCount(1)
      await expect(row(directory(page), 'omar-haddad')).toBeVisible()
      await search.fill('כהן')
      await expect(row(directory(page), 'yael-cohen')).toBeVisible()
      await search.fill('zzzz')
      await expect(page.getByRole('status').filter({ hasText: 'zzzz' })).toBeVisible()
      await expect(directory(page)).toHaveCount(0)
      await search.fill('omar had')
      await row(directory(page), 'omar-haddad').getByRole('link').click()
      await expect(page).toHaveURL(/\/u\/omar-haddad$/)
    })

    test.describe('as a new person', () => {
      test.use({ account: 'none' })

      test('accepts the welcome request, sends one, and gets the new friend in the list and the feed', async ({ page, baseURL }, testInfo) => {
        // A sign-up, three full app loads (each fetches the dev server's modules again, 3 to 9 s on the test machine) and
        // three clicks: it took 27 to 34 s of the default 30 s, and was over it when the whole spec ran (the last check,
        // on the feed, was reached with the post already shown).
        test.slow()
        const who = `${lang}-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}`
        const headers = { Origin: baseURL! }
        // page.request shares the page's cookies, so this signs the page in.
        const signUp = await page.request.post('/api/auth/sign-up/email', {
          headers,
          data: { name: `People ${who}`, email: `people-${who}@e2e.test`, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
        })
        expect(signUp.status()).toBe(200)
        const onboarding = await page.request.post('/api/data/me/onboarding', { headers, data: { handle: `people-${who}` } })
        expect(onboarding.status()).toBe(200)

        await page.goto('/people')
        await row(requests(page), 'priya-n').getByRole('button', { name: t.friend.accept }).click()
        await expect(requests(page)).toHaveCount(0)
        const priya = row(directory(page), 'priya-n')
        await expect(priya.getByRole('button', { name: t.friend.friends })).toBeVisible()

        const ben = row(directory(page), 'ben-carter')
        await ben.getByRole('button', { name: t.friend.add }).click()
        await expect(ben.getByRole('button', { name: t.friend.requested })).toBeVisible()
        await expect(page).toHaveURL(/\/people$/)

        await page.goto('/u/me?tab=friends')
        const grid = page.getByRole('list', { name: t.profile.tab.friends })
        await expect(grid.getByRole('listitem')).toHaveCount(5)
        await expect(grid.getByRole('button', { name: t.friend.friends })).toHaveCount(5)
        expect(await noSidewaysScroll(page)).toBe(true)

        await page.goto('/?tab=friends')
        const post = page
          .locator('main [data-slot="post-card"]')
          .filter({ has: page.locator(`a[href="/p/${priyaPost.id}"]`) })
        await expect(post).toBeVisible()
        await expect(post).toContainText(nameOf('priya-n'))
      })
    })
  })
}
