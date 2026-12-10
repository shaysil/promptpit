// The profile of the network layout over the seeded database (SPEC §6.9, §6.8, NETWORK §6), on the phone (390 px) and the
// desktop (1280 px) projects. Friend changes use people no other spec relies on, one per language and project, so runs
// in parallel do not meet. Nothing here accepts a request: the home spec counts on the member's friends.
import type { Locator, Page, TestInfo } from '@playwright/test'
import { SEED_USERS } from '../../api/_db/seed/users.ts'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { ACCOUNTS } from './env.ts'
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

const nameOf = (handle: string) => SEED_USERS.find((u) => u.handle === handle)!.name
const header = (page: Page) => page.locator('[data-slot="profile-header"]')
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)
const box = async (locator: Locator) => (await locator.boundingBox())!

/** Whom each run may change: `add` is a stranger to the member, `unfriend` a welcome friend of the admin. */
const TARGETS: Record<string, { add: string; unfriend: string }> = {
  'en-phone': { add: 'liam-oconnor', unfriend: 'maya-rosen' },
  'en-desktop': { add: 'sofia-alvarez', unfriend: 'omar-haddad' },
  'he-phone': { add: 'jonas-becker', unfriend: 'yael-cohen' },
  'he-desktop': { add: 'chen-wei', unfriend: 'noam-barak' },
}
const target = (lang: string, info: TestInfo) => TARGETS[`${lang}-${info.project.name}`]!

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`profile (${lang})`, () => {
    test.use({ lang })

    const tabs = (page: Page) => page.getByRole('navigation', { name: t.profile.tabsLabel })
    const projects = (page: Page) => page.getByRole('region', { name: t.profile.projects })

    test("another person's header card, Projects card and posts", async ({ page }, testInfo) => {
      const phone = testInfo.project.name === 'phone'
      const width = page.viewportSize()!.width
      await page.goto('/u/priya-n')
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
      const card = header(page)
      const name = card.getByRole('heading', { level: 2, name: nameOf('priya-n') })
      await expect(name).toBeVisible()
      await expect(card.getByText('@priya-n')).toHaveCSS('direction', 'ltr')
      expect((await box(card.locator('[data-slot="profile-band"]'))).height).toBe(112)
      expect((await box(card.locator('[data-slot="avatar"]'))).width).toBe(112)
      await expect(card.getByRole('link', { name: t.profile.edit })).toHaveCount(0)
      await expect(card.getByRole('link', { name: t.settings.title })).toHaveCount(0)
      // The welcome request is from Priya, so the member answers it here.
      const accept = card.getByRole('button', { name: t.friend.accept })
      await expect(accept).toBeVisible()
      await expect(card.getByRole('button', { name: t.friend.decline })).toBeVisible()
      await expect(tabs(page).getByRole('link', { name: t.profile.tab.posts })).toHaveAttribute('aria-current', 'page')

      // One centred column of at most 760 px; full-bleed on the phone.
      const frame = await box(card)
      if (phone) expect(frame.width).toBe(width)
      else {
        expect(frame.width).toBe(760)
        expect(Math.abs(frame.x - (width - frame.x - frame.width))).toBeLessThanOrEqual(1)
        // The friend action sits at the inline-end of the name.
        const [action, title] = [await box(accept), await box(name)]
        expect(lang === 'he' ? action.x < title.x : action.x > title.x).toBe(true)
      }

      await expect(projects(page).getByRole('group', { name: 'mdn/dom-examples' })).toBeVisible()
      expect((await box(projects(page).locator('[data-slot="repo-band"]').first())).height).toBe(96)
      const posts = page.locator('main [data-slot="post-card"]')
      await expect(posts.first()).toBeVisible()
      expect((await box(projects(page))).y).toBeLessThan((await box(posts.first())).y)
      expect(await noSidewaysScroll(page)).toBe(true)
      if (phone) expect(await smallTargets(page)).toEqual([])
    })

    test('the counts open their part of the profile', async ({ page }) => {
      await page.goto('/u/priya-n')
      const card = header(page)
      await card.locator('a[href="/u/priya-n?tab=posts#projects"]').click()
      await expect(page).toHaveURL(/\?tab=posts#projects$/)
      await expect(projects(page)).toBeInViewport()
      // A page load on the anchor reaches it once the data is there.
      await page.reload()
      await expect(projects(page)).toBeInViewport()
      await card.locator('a[href="/u/priya-n?tab=friends"]').or(tabs(page).getByRole('link', { name: t.profile.tab.friends })).first().click()
      await expect(page).toHaveURL(/\?tab=friends$/)
    })

    test('your own profile: Edit profile and Settings, no friend button, and a grid of friends', async ({ page }, testInfo) => {
      await page.goto('/u/me')
      const card = header(page)
      await expect(card.getByRole('heading', { level: 2, name: ACCOUNTS.member.name })).toBeVisible()
      await expect(card.getByRole('link', { name: t.profile.edit })).toHaveAttribute('href', '/settings#profile')
      await expect(card.getByRole('link', { name: t.settings.title })).toHaveAttribute('href', '/settings')
      await expect(card.locator('[data-slot="friend-button"]')).toHaveCount(0)

      await tabs(page).getByRole('link', { name: t.profile.tab.friends }).click()
      await expect(page).toHaveURL(/\/u\/me\?tab=friends$/)
      const grid = page.getByRole('list', { name: t.profile.tab.friends })
      await expect(grid.getByRole('listitem')).toHaveCount(4)
      const [first, second] = [await box(grid.getByRole('listitem').nth(0)), await box(grid.getByRole('listitem').nth(1))]
      if (testInfo.project.name === 'phone') {
        expect(second.y).toBeGreaterThan(first.y)
        expect(await smallTargets(page)).toEqual([])
      } else {
        expect(second.y).toBe(first.y)
        expect(lang === 'he' ? second.x < first.x : second.x > first.x).toBe(true)
      }
      expect(await noSidewaysScroll(page)).toBe(true)

      // The whole card opens the friend's profile.
      await grid.getByRole('listitem').first().click({ position: { x: 20, y: 20 } })
      await expect(page).toHaveURL(/\/u\/(maya-rosen|omar-haddad|yael-cohen|noam-barak)$/)
      await expect(header(page).getByRole('button', { name: t.friend.friends })).toBeVisible()

      await page.goto('/u/me')
      await card.getByRole('link', { name: t.settings.title }).click()
      await expect(page).toHaveURL(/\/settings$/)
    })

    test('an admin has the label', async ({ page }) => {
      await page.goto(`/u/${ACCOUNTS.admin.handle}`)
      await expect(header(page).getByText(t.profile.admin, { exact: true })).toBeVisible()
    })

    test('an unknown handle says so and links to People', async ({ page }) => {
      await page.goto('/u/nobody-here')
      await expect(page.getByText(t.profile.notFound)).toBeVisible()
      expect(await noSidewaysScroll(page)).toBe(true)
      await page.getByRole('link', { name: t.profile.findPeople }).click()
      await expect(page).toHaveURL(/\/people$/)
    })

    test('sends a friend request and cancels it', async ({ page }, testInfo) => {
      const { add } = target(lang, testInfo)
      await page.goto(`/u/${add}`)
      const card = header(page)
      await card.getByRole('button', { name: t.friend.add }).click()
      const requested = card.getByRole('button', { name: t.friend.requested })
      await expect(requested).toBeFocused()
      await page.reload()
      await requested.click()
      await page.getByRole('menuitem', { name: t.friend.cancel }).click()
      await expect(card.getByRole('button', { name: t.friend.add })).toBeFocused()
    })

    test.describe('as the admin', () => {
      test.use({ account: 'admin' })

      test('unfriends only after a confirmation', async ({ page }, testInfo) => {
        const { unfriend } = target(lang, testInfo)
        await page.goto(`/u/${unfriend}`)
        const card = header(page)
        const friends = card.getByRole('button', { name: t.friend.friends })
        const ask = async () => {
          await friends.click()
          await page.getByRole('menuitem', { name: t.friend.unfriend }).click()
          return page.getByRole('dialog')
        }
        await (await ask()).getByRole('button', { name: t.common.cancel }).click()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(friends).toBeFocused()

        await (await ask()).getByRole('button', { name: t.friend.unfriend, exact: true }).click()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(card.getByRole('button', { name: t.friend.add })).toBeFocused()
      })
    })
  })
}
