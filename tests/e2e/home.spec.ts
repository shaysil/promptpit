// The home screen of the network layout over the seeded database (SPEC §6.3, NETWORK §3 and §5), at 390, 820 and
// 1280 px. Other specs post as the same account while this runs, so nothing here counts on being first or alone.
import type { Page } from '@playwright/test'
import { SEED_POSTS } from '../../api/_db/seed/posts.ts'
import { WELCOME_PACKAGE } from '../../api/_db/seed/welcome.ts'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { E2E_ENV, PASSWORD } from './env.ts'
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

const cards = (page: Page) => page.locator('main [data-slot="post-card"]')
const card = (page: Page, id: string) => cards(page).filter({ has: page.locator(`a[href="/p/${id}"]`) })
const toEnd = (page: Page) => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))

// Against the set viewport: a phone widens `window.innerWidth` to fit content that overflows.
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

/** The seeded posts on screen, sorted (each card's Comment link names its post). */
const shownSeedPosts = (page: Page) =>
  page.locator('main [data-slot="action-bar"] a[href^="/p/p-"]').evaluateAll((links) =>
    links.map((a) => a.getAttribute('href')!.slice(3)).sort(),
  )

/** A new member's friends come with the welcome package. */
const friendsPosts = SEED_POSTS.filter((p) => WELCOME_PACKAGE.friends.includes(p.authorId))
  .map((p) => p.id)
  .sort()

/** Scrolls on until the post's card is there: the feed loads 10 at a time. */
async function scrollTo(page: Page, id: string) {
  await expect(async () => {
    await toEnd(page)
    await expect(card(page, id)).toBeVisible({ timeout: 1000 })
  }).toPass()
  await card(page, id).scrollIntoViewIfNeeded()
  return card(page, id)
}

const WIDTHS = [
  { width: 390, height: 844, project: 'phone' },
  { width: 820, height: 900, project: 'desktop' },
  { width: 1280, height: 800, project: 'desktop' },
] as const

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  for (const { width, height, project } of WIDTHS) {
    test.describe(`home (${lang}, ${width} px)`, () => {
      test.use({ lang, viewport: { width, height } })

      test.beforeEach(async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== project, `${width} px runs in the ${project} project`)
        await page.goto('/')
        await expect(cards(page).first()).toBeVisible()
      })

      const composer = (page: Page) => page.getByRole('region', { name: t.feed.composer.label })
      const liveRow = (page: Page) => page.locator('main a[href="/?filter=projects"]')
      const tabs = (page: Page) => page.getByRole('group', { name: t.feed.tabsLabel })

      test('lays out the composer, Live this week and the side columns for the width', async ({ page }) => {
        await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
        const summary = page.getByRole('complementary', { name: t.feed.side.profileLabel })
        const side = page.getByRole('complementary', { name: t.feed.side.label })
        const top = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!.y

        if (width === 390) {
          await expect(composer(page)).toHaveCount(0)
          await expect(liveRow(page)).toBeVisible()
          expect(await top(tabs(page))).toBeLessThan(60)
          expect(await top(liveRow(page))).toBeGreaterThan(await top(tabs(page)))
          // Full-bleed cards.
          expect((await cards(page).first().boundingBox())!.width).toBe(width)
        } else if (width === 820) {
          await expect(composer(page)).toBeVisible()
          await expect(liveRow(page)).toBeVisible()
          expect(await top(liveRow(page))).toBeGreaterThan(await top(composer(page)))
          expect(await top(tabs(page))).toBeGreaterThan(await top(liveRow(page)))
          await expect(page.getByRole('complementary')).toHaveCount(0)
        } else {
          await expect(composer(page)).toBeVisible()
          await expect(liveRow(page)).toHaveCount(0)
          await expect(summary.locator('a[href$="?tab=friends"]')).toContainText(t.feed.tab.friends)
          await expect(side.getByRole('region', { name: t.feed.side.live })).toBeVisible()
          const cohort = side.getByRole('region', { name: t.feed.side.cohort })
          await expect(cohort.getByRole('button', { name: new RegExp(`^${t.feed.side.addFriend}`) })).toHaveCount(3)
          await expect(cohort.getByRole('link', { name: t.feed.side.seeEveryone })).toHaveAttribute('href', '/people')
          // The summary is at the inline-start of the feed, the side column at its inline-end.
          const x = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!.x
          const [start, middle, end] = [await x(summary), await x(page.locator('main')), await x(side)]
          if (lang === 'he') expect(start > middle && middle > end).toBe(true)
          else expect(start < middle && middle < end).toBe(true)
        }
        expect(await noSidewaysScroll(page)).toBe(true)
      })

      test('loads more posts on scroll', async ({ page }) => {
        // Prompts are always left to right, also on the Hebrew page.
        await expect(page.locator('main [data-slot="prompt-block"] p').first()).toHaveCSS('direction', 'ltr')
        const first = await cards(page).count()
        await expect(async () => {
          await toEnd(page)
          expect(await cards(page).count()).toBeGreaterThan(first)
        }).toPass()
        expect(await noSidewaysScroll(page)).toBe(true)
      })

      test('the Friends tab and the filter live in the URL', async ({ page }) => {
        await tabs(page).getByRole('link', { name: t.feed.tab.friends, exact: true }).click()
        await expect(page).toHaveURL(/\?tab=friends$/)
        // Only the friends' seeded posts, and all of them.
        await expect(async () => {
          await toEnd(page)
          expect(await shownSeedPosts(page)).toEqual(friendsPosts)
        }).toPass()

        await page.getByRole('button', { name: t.feed.filterButton.replace('{{filter}}', t.feed.filter.allPosts) }).click()
        await page.getByRole('menuitemradio', { name: t.feed.filter.projects }).click()
        await expect(page).toHaveURL(/\?tab=friends&filter=projects$/)
        // Every card left carries a repo: a project card or an attachment.
        await expect(cards(page).first()).toBeVisible()
        await expect(
          cards(page).filter({ hasNot: page.locator('[data-slot="repo-card"], [data-slot="repo-attachment"]') }),
        ).toHaveCount(0)
        expect(await noSidewaysScroll(page)).toBe(true)
      })

      test('long and mixed-direction content stays inside the screen', async ({ page }) => {
        // p-35: the 6,000-character prompt. p-32: a Hebrew caption above an English prompt. p-20: an unbroken URL.
        for (const id of ['p-35', 'p-32', 'p-20']) {
          const found = await scrollTo(page, id)
          expect((await found.boundingBox())!.width).toBeLessThanOrEqual(width)
          expect(await found.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
          expect(await noSidewaysScroll(page)).toBe(true)
        }
        await expect(card(page, 'p-32').locator('[data-slot="prompt-block"] p')).toHaveCSS('direction', 'ltr')
        await expect(card(page, 'p-32').getByText(/^מבקשת/)).toHaveCSS('direction', 'rtl')
        await card(page, 'p-35').getByRole('button', { name: t.postCard.prompt.showFull }).click()
        await expect(card(page, 'p-35').getByRole('button', { name: t.postCard.prompt.showFull })).toHaveCount(0)
        expect(await noSidewaysScroll(page)).toBe(true)
      })

      test('a composer shortcut opens the composer on its type', async ({ page }) => {
        test.skip(width === 390, 'phones have no composer card')
        await composer(page).getByRole('button', { name: t.feed.composer.video, exact: true }).click()
        await expect(page).toHaveURL(/\?view=compose&type=video$/)
        const dialog = page.getByRole('dialog', { name: t.composer.title })
        await expect(dialog.getByRole('textbox', { name: t.composer.video.label })).toBeVisible()
        await page.goBack()
        await expect(dialog).toHaveCount(0)
      })

      test('every target on the phone is 44 px', async ({ page }) => {
        test.skip(width !== 390, 'a 390 x 844 phone check')
        await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0)
        expect(await smallTargets(page)).toEqual([])
      })
    })
  }
}

// The new-member card (MASCOT.md §4) belongs to a person with no posts. The shared accounts post, so this one signs up
// fresh through the real routes (see "blocking a member" in social.spec.ts) and keeps to itself.
for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`the new-member card (${lang})`, () => {
    test.use({ lang })

    test('shows for a member with no posts, and is gone once they post a prompt', async ({ browser, playwright, baseURL }, testInfo) => {
      const who = `${lang}-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}`
      const api = await playwright.request.newContext({
        baseURL,
        extraHTTPHeaders: { Origin: baseURL! },
        storageState: { cookies: [], origins: [] },
      })
      const signUp = await api.post('/api/auth/sign-up/email', {
        data: { name: `Start ${who}`, email: `start-${who}@e2e.test`, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
      })
      expect(signUp.status()).toBe(200)
      const onboarding = await api.post('/api/data/me/onboarding', { data: { handle: `start-${who}` } })
      expect(onboarding.status()).toBe(200)
      const { cookies } = await api.storageState()
      await api.dispose()

      const context = await browser.newContext({
        storageState: {
          cookies,
          origins: [{ origin: baseURL!, localStorage: [{ name: 'pp.ui', value: JSON.stringify({ theme: 'light', language: lang }) }] }],
        },
      })
      const page = await context.newPage()
      const phone = testInfo.project.name === 'phone'
      await page.goto('/')
      const start = page.getByRole('region', { name: t.feed.start.title })
      await expect(start).toBeVisible()
      await expect(start.getByText(t.feed.start.body)).toBeVisible()
      // Pit is decorative, and the only one in the card (the chat bubble's Pit, from 1120 px, is outside it).
      await expect(start.locator('svg[data-expression]')).toHaveCount(1)
      expect(await noSidewaysScroll(page)).toBe(true)

      await start.getByRole('button', { name: t.feed.start.action }).click()
      // A dialog from 640 px, the composer screen on phones; the prompt type is chosen either way.
      const form = phone ? page.locator('main') : page.getByRole('dialog', { name: t.composer.title })
      await expect(form.getByRole('textbox', { name: t.composer.prompt.label })).toBeVisible()
      await form.getByRole('combobox', { name: t.composer.caption.optional }).fill(`first prompt ${who}`)
      await form.getByRole('textbox', { name: t.composer.prompt.label }).fill('Summarise this repository in three lines.')
      await form.getByRole('button', { name: t.composer.post, exact: true }).click()
      await expect(page.getByText(t.composer.posted, { exact: true })).toBeVisible()

      // Gone with no reload, and the new post is the first card.
      await expect(page.getByRole('region', { name: t.feed.start.title })).toHaveCount(0)
      await expect(cards(page).first()).toContainText('Summarise this repository in three lines.')
      await context.close()
    })
  })
}
