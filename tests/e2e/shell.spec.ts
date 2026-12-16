import type { Locator, Page, TestInfo } from '@playwright/test'
import { expect, test } from './fixtures.ts'

const NAV_EN = ['Feed', 'People', 'Messages', 'Market', 'Post', 'Alerts', 'Profile'] // the phone's seven tabs

const BRAND = 'rgb(124, 58, 237)'

/** The items' names in order (the Profile tab's avatar initials are hidden from assistive tech, so not part of the name). */
async function expectLinkNames(links: Locator, names: string[]) {
  await expect(links).toHaveCount(names.length)
  // The Alerts link's name also says how many are unread (a new account has the welcome friend request).
  const unread: Record<string, RegExp> = {
    Alerts: /^Alerts(, \d+ unread alerts?)?$/,
    'התראות': /^התראות(, .+)?$/,
    Messages: /^Messages(, \d+ unread conversations?)?$/,
    'הודעות': /^הודעות(, .+)?$/,
  }
  for (const [i, name] of names.entries()) await expect(links.nth(i)).toHaveAccessibleName(unread[name] ?? name)
}

const noSidewaysScroll = (page: Page) => page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)

/**
 * The top bar and page columns from 640 px (SPEC §6.1, NETWORK §2): the logo and the seven items (Feed, People, Messages,
 * Market, Post, Alerts, Profile) in one 60 px row; from 1120 px three columns (232 / feed / 288) in at most 1176 px, below that one
 * centred column of at most 560 px; no sideways scroll.
 */
async function expectTopBar(page: Page, names: { nav: string; items: string[]; profile: string; columns: string[] }) {
  const bar = page.getByRole('banner')
  const nav = bar.getByRole('navigation', { name: names.nav })
  await expect(page.getByRole('navigation')).toHaveCount(1)
  // Home's side columns are there from 1120 px only.
  const columns = page.viewportSize()!.width >= 1120 ? names.columns : []
  await expect(page.getByRole('complementary')).toHaveCount(columns.length)
  for (const name of columns) await expect(page.getByRole('complementary', { name })).toBeVisible()
  const items = nav.locator('a, button')
  await expectLinkNames(items, names.items)
  const logo = bar.getByRole('link', { name: 'PromptPit' })
  await expect(logo).toBeVisible()
  const logoBox = (await logo.boundingBox())!
  expect(logoBox.height).toBeGreaterThanOrEqual(44)
  expect(Math.abs(logoBox.y + logoBox.height / 2 - 30)).toBeLessThanOrEqual(1)
  for (const item of await items.all()) {
    await expect(item).toBeVisible()
    const box = (await item.boundingBox())!
    // 76 px from 768 px (NETWORK §2); below it the seven items share a 640 px bar at 60 px.
    expect(box.width).toBeGreaterThanOrEqual(page.viewportSize()!.width >= 768 ? 76 : 60)
    expect(Math.round(box.height)).toBe(60)
    // Inside the viewport (a right-to-left page hides what spills past its left edge, so scrollWidth alone proves nothing).
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    // One row: every control is centred on the same line.
    expect(Math.abs(box.y + box.height / 2 - 30)).toBeLessThanOrEqual(1)
    // A 22 px icon (or the 28 px avatar) over a 12 px label.
    await expect(item.locator('[data-slot="nav-label"]')).toHaveCSS('font-size', '12px')
  }
  expect(Math.round((await bar.boundingBox())!.height)).toBe(61)
  await expect(page.getByRole('button', { name: /New post|פוסט חדש/ })).toHaveCount(0)
  // The active item is violet with a 2 px --brand-mark bar on its bottom edge.
  const active = nav.locator('a[aria-current="page"]')
  await expect(active).toHaveCSS('color', BRAND)
  await expect(active).toHaveCSS('font-weight', '600')
  const mark = active.locator('[data-slot="nav-active-bar"]')
  await expect(mark).toHaveCSS('background-color', BRAND)
  const markBox = (await mark.boundingBox())!
  const activeBox = (await active.boundingBox())!
  expect(Math.round(markBox.height)).toBe(2)
  expect(Math.abs(markBox.y + markBox.height - (activeBox.y + activeBox.height))).toBeLessThanOrEqual(1)

  const viewport = page.viewportSize()!
  const main = (await page.getByRole('main').boundingBox())!
  const slots = page.locator('[data-slot="columns"]')
  if (viewport.width >= 1120) {
    const grid = (await slots.boundingBox())!
    expect(grid.width).toBeLessThanOrEqual(1176)
    expect(Math.abs(grid.x - (viewport.width - grid.x - grid.width))).toBeLessThanOrEqual(1)
    expect(Math.round((await page.locator('[data-slot="profile-summary-column"]').boundingBox())!.width)).toBe(232)
    expect(Math.round((await page.locator('[data-slot="side-column"]').boundingBox())!.width)).toBe(288)
    expect(main.width).toBeLessThanOrEqual(560)
    if (viewport.width >= 1176) expect(Math.round(main.width)).toBe(560)
    // The logo and the first column start on the same line (24 px padding).
    // In Hebrew the logo is at the inline-end (the right), so its right edge meets the grid's padding edge.
    const rtl = (await page.locator('html').getAttribute('dir')) === 'rtl'
    if (rtl) expect(Math.round(logoBox.x + logoBox.width)).toBe(Math.round(grid.x + grid.width - 24))
    else expect(Math.round(logoBox.x)).toBe(Math.round(grid.x + 24))
  } else {
    await expect(slots).toHaveCount(0)
    expect(Math.round(main.width)).toBe(560)
    expect(Math.abs(main.x - (viewport.width - main.x - main.width))).toBeLessThanOrEqual(1)
  }
  expect(await noSidewaysScroll(page)).toBe(true)
  // Profile is a menu button; its first item is the person's own profile. Last, so the open menu moves nothing measured above.
  const me = bar.getByRole('button', { name: names.profile, exact: true })
  await expect(me).toHaveAttribute('aria-haspopup', 'menu')
  await me.click()
  await expect(page.getByRole('menuitem').first()).toHaveAttribute('href', '/u/me')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
}

const TOP_EN = {
  nav: 'Main',
  items: ['Feed', 'People', 'Messages', 'Market', 'Post', 'Alerts', 'Profile'],
  profile: 'Profile',
  columns: ['Your profile', 'Cohort highlights', 'Chats'] // the home side columns, then the chat dock (UX.6),
}
const TOP_HE = {
  nav: 'ראשי',
  items: ['פיד', 'אנשים', 'הודעות', 'שוק', 'פרסום', 'התראות', 'פרופיל'],
  profile: 'פרופיל',
  columns: ['הפרופיל האישי', 'מה חדש במחזור', 'שיחות'],
}

test.describe('app shell (English)', () => {
  test('phone shows a logo-only top bar and seven tabs (Messages after People, Market fourth, Post fifth); desktop shows one top bar', async ({ page }, testInfo) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible()
    const nav = page.getByRole('navigation', { name: 'Main' })
    await expect(nav).toHaveCount(1)

    if (testInfo.project.name === 'phone') {
      const banner = page.getByRole('banner')
      await expect(banner.getByRole('link', { name: 'PromptPit' })).toBeVisible()
      await expect(banner.getByRole('link')).toHaveCount(1)
      await expect(banner.getByRole('button')).toHaveCount(0)
      await expect(banner.locator('[data-slot="avatar"]')).toHaveCount(0)
      const items = nav.locator('a, button')
      await expectLinkNames(items, NAV_EN)
      // Tab bar: every item at least 44x44, and the 64 px bar sits at the bottom edge.
      for (const item of await items.all()) {
        const box = (await item.boundingBox())!
        expect(box.width).toBeGreaterThanOrEqual(44)
        expect(box.height).toBeGreaterThanOrEqual(44)
        // Seven labels share 390 px (MK-spec Constraints): none wraps or is cut off.
        const label = item.locator('[data-slot="nav-label"]')
        const labelBox = (await label.boundingBox())!
        expect(labelBox.height).toBeLessThan(20)
        expect(labelBox.x).toBeGreaterThanOrEqual(box.x - 0.5)
        expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(box.x + box.width + 0.5)
        expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
        await expect(label).toHaveCSS('font-size', '11px')
      }
      const bar = (await nav.boundingBox())!
      expect(Math.round(bar.height)).toBe(64)
      expect(Math.round(bar.y + bar.height)).toBe(844)
      // A soft upward shadow on the white bar, and the active item (Feed) in violet.
      expect(await nav.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none')
      await expect(nav.getByRole('link', { name: 'Feed' })).toHaveCSS('color', BRAND)
      await expect(nav.getByRole('link', { name: 'People' })).not.toHaveCSS('color', BRAND)
      // The Profile tab carries the 28 px avatar, and its label lines up with the others.
      const avatar = (await nav.getByRole('button', { name: 'Profile' }).locator('[data-slot="avatar"]').boundingBox())!
      expect(Math.round(avatar.width)).toBe(28)
      expect(Math.round(avatar.height)).toBe(28)
      const labelY = async (name: string) => (await nav.getByText(name, { exact: true }).boundingBox())!.y
      expect(await labelY('Profile')).toBeCloseTo(await labelY('Feed'), 0)
      expect(Math.round((await banner.boundingBox())!.height)).toBe(52)
      expect(await noSidewaysScroll(page)).toBe(true)
    } else {
      await expectTopBar(page, TOP_EN)
      // The page is --page, Feed is active and People is muted; the feed is the 560 px middle column at 1280 px.
      await expect(nav.getByRole('link', { name: 'People' })).not.toHaveCSS('color', BRAND)
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(247, 248, 250)')
      expect(Math.round((await page.locator('[data-slot="columns"]').boundingBox())!.width)).toBe(1176)
    }
  })

  test('phone tab bar: the active Messages label (600, the widest) stays inside its tab and uncut', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'the tab bar is the phone layout (390 px)')
    await page.goto('/messages')
    await expect(page.getByRole('heading', { level: 1, name: 'Messages' })).toBeVisible()
    const item = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Messages/ })
    await expect(item).toHaveAttribute('aria-current', 'page')
    const label = item.locator('[data-slot="nav-label"]')
    await expect(label).toHaveCSS('font-weight', '600')
    await expect(label).toHaveCSS('font-size', '11px')
    const box = (await item.boundingBox())!
    const labelBox = (await label.boundingBox())!
    expect(labelBox.height).toBeLessThan(20)
    expect(labelBox.x).toBeGreaterThanOrEqual(box.x - 0.5)
    expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(box.x + box.width + 0.5)
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(await noSidewaysScroll(page)).toBe(true)
  })

  test('tapping Feed on the home screen scrolls to the top and keeps the URL', async ({ page }) => {
    await page.goto('/?tab=friends')
    await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible()
    // The page is made long enough to scroll, whatever the feed holds. The feed has finished loading first (its skeleton gives way to posts, which would move the page), and the browser
    // keeps no scroll anchor, so nothing arriving later shifts the scroll position.
    await expect(page.getByRole('status', { name: 'Loading posts' })).toHaveCount(0)
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => {
      document.documentElement.style.overflowAnchor = 'none'
      const filler = document.createElement('div')
      filler.style.height = '2000px'
      document.querySelector('main')!.append(filler)
      window.scrollTo(0, 800)
    })
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Feed' }).click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await expect(page).toHaveURL(/\/\?tab=friends$/)
  })

  test('there is no floating New post button; the phone Post tab is a plain tab-bar link to /compose', async ({ page }, testInfo) => {
    await page.goto('/')
    // The shell has rendered first: a count of 0 before the app is up would prove nothing.
    await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'New post' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'New post' })).toHaveCount(0)
    if (testInfo.project.name === 'phone') {
      const post = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Post' })
      await expect(post).toHaveAttribute('href', '/compose')
      // Nothing is fixed to the viewport apart from the tab bar.
      const fixed = await page.evaluate(
        () => [...document.querySelectorAll('body *')].filter((el) => getComputedStyle(el).position === 'fixed').map((el) => el.tagName + ':' + (el.getAttribute('aria-label') ?? '')),
      )
      expect(fixed.every((f) => f.startsWith('NAV:'))).toBe(true)
      // Every main screen has the seven tabs.
      for (const path of ['/people', '/alerts', '/messages', '/market', '/u/me', '/settings']) {
        await page.goto(path)
        await expect(page.getByRole('navigation', { name: 'Main' }).locator('a, button')).toHaveCount(7)
      }
    }
  })

  test('on phones the last row of a long page scrolls clear of the tab bar', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'the tab bar is the phone layout')
    await page.goto('/people')
    await expect(page.getByRole('heading', { level: 1, name: 'People' })).toBeVisible()
    // The screens are placeholders until M3-M5, so stand in for a long page: a tall block ending in a 44 px control.
    await page.evaluate(() => {
      const main = document.querySelector('main')!
      const filler = document.createElement('div')
      filler.style.height = '2000px'
      const last = document.createElement('button')
      last.id = 'last-row'
      last.style.cssText = 'display:block;margin-inline-start:auto;width:44px;height:44px'
      last.textContent = 'x'
      filler.append(last)
      main.firstElementChild!.append(filler)
    })
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const bar = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!
    await expect
      .poll(async () => {
        const last = (await page.locator('#last-row').boundingBox())!
        return last.y + last.height <= bar.y
      })
      .toBe(true)
    // And the page padding covers the bar: 64 tab bar + 16 gap.
    const pb = await page.locator('main').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))
    expect(pb).toBeGreaterThanOrEqual(80)
  })

  test('nav items navigate and mark the current page', async ({ page }, testInfo) => {
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'Main' })
    await nav.getByRole('link', { name: 'People' }).click()
    await expect(page).toHaveURL(/\/people$/)
    await expect(page.getByRole('heading', { level: 1, name: 'People' })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'People' })).toHaveAttribute('aria-current', 'page')
    if (testInfo.project.name === 'desktop') {
      // From 1120 px, off the chat pages, Messages opens the dock's list of chats (RC-spec §3); "See all in Messages" goes to the page.
      await nav.getByRole('button', { name: /^Messages/ }).click()
      await page.getByRole('link', { name: 'See all in Messages' }).click()
    } else {
      await nav.getByRole('link', { name: /^Messages/ }).click()
    }
    await expect(page).toHaveURL(/\/messages$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Messages' })).toBeVisible()
    await expect(nav.getByRole('link', { name: /^Messages/ })).toHaveAttribute('aria-current', 'page')
    // A mention alert opens a message by its hash (RC.8); the shell keeps it for the thread to act on (RC.15).
    // `x` is no conversation of this member, so the thread page settles on not-found (RC-spec §1) after its loading state
    // (whose h1 is "Messages"): the test waits for the settled state, not for the one that is gone in a moment.
    await page.goto('/messages/x#m-y')
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    expect(page.url()).toMatch(/\/messages\/x#m-y$/)
    await expect(nav.getByRole('link', { name: /^Messages/ })).toHaveAttribute('aria-current', 'page')
    await nav.getByRole('link', { name: 'Market' }).click()
    await expect(page).toHaveURL(/\/market$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Market' })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'Market' })).toHaveAttribute('aria-current', 'page')
    await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1)
    await nav.getByRole('link', { name: 'Alerts' }).click()
    await expect(page).toHaveURL(/\/alerts$/)
    // Profile is the last item of the tab bar and of the top bar: a menu whose My profile goes there.
    const profile = page.getByRole('button', { name: 'Profile', exact: true })
    await profile.click()
    await expect(page).toHaveURL(/\/alerts$/)
    await page.getByRole('menuitem', { name: 'My profile' }).click()
    await expect(page).toHaveURL(/\/u\/me$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(profile).toHaveAttribute('aria-current', 'page')
  })

  test('Post goes to /compose on phones and opens the compose dialog once elsewhere', async ({ page }, testInfo) => {
    await page.goto('/people')
    if (testInfo.project.name === 'phone') {
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Post' }).click()
      await expect(page).toHaveURL(/\/compose$/)
      await expect(page.getByRole('heading', { level: 1, name: 'New post' })).toBeVisible()
      // Full screen: no top bar, no tab bar.
      await expect(page.getByRole('navigation')).toHaveCount(0)
      await expect(page.getByRole('banner')).toHaveCount(0)
      // Close goes back to where the person was.
      await page.getByRole('button', { name: 'Close' }).click()
      await expect(page).toHaveURL(/\/people$/)
      await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Post' })).toBeVisible()
    } else {
      const post = page.getByRole('banner').getByRole('button', { name: 'Post' })
      await post.click()
      await expect(page.getByRole('dialog', { name: 'New post' })).toBeVisible()
      await expect(page).toHaveURL(/\/people\?view=compose$/)
      await page.goBack()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page).toHaveURL(/\/people$/)
      await expect(post).toBeFocused()
      // Escape closes it too, through history.
      await post.click()
      await expect(page.getByRole('dialog', { name: 'New post' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page).toHaveURL(/\/people$/)
      await expect(post).toBeFocused()
      // With the dialog already open (a direct load), the button behind it must not stack a second one. The dialog
      // is modal, so the button is out of the accessibility tree and only a scripted click can reach it.
      await page.goto('/people?view=compose')
      await expect(page.getByRole('dialog')).toHaveCount(1)
      await page.locator('header:has(nav[aria-label="Main"])').getByRole('button', { name: 'Post', includeHidden: true }).evaluate((el) => (el as HTMLElement).click())
      await expect(page.getByRole('dialog')).toHaveCount(1)
      await expect(page).toHaveURL(/\/people\?view=compose$/)
    }
  })

  test('an unknown ?view= leaves the page and its tab bar alone on phones', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'the tab bar is the phone layout')
    await page.goto('/people?view=no-such-view')
    await expect(page.getByRole('heading', { level: 1, name: 'People' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Main' }).locator('a, button')).toHaveCount(7)
  })

  test('an unknown route shows the not-found page with a link to the feed', async ({ page }) => {
    await page.goto('/definitely/not/here')
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    await page.getByRole('link', { name: 'Back to feed' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible()
  })

  test('the skip link is first in tab order and moves focus to the main content', async ({ page }) => {
    await page.goto('/')
    // The shell appears once the session has been read.
    await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible()
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Skip to content' })
    await expect(skip).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('main')).toBeFocused()
    await expect(page).toHaveURL(/\/$/)
  })

  test('a gallery dialog opened through useOverlay closes on Back', async ({ page }) => {
    await page.goto('/dev/ui')
    const trigger = page.getByRole('button', { name: 'History overlay' })
    await trigger.click()
    await expect(page.getByRole('dialog', { name: 'New post' })).toBeVisible()
    await expect(page).toHaveURL(/\/dev\/ui\?view=compose$/)
    await page.goBack()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/dev\/ui$/)
    await expect(trigger).toBeFocused()
    // Opening again and closing with the dialog's own button also goes back through history.
    await trigger.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/dev\/ui$/)
    await expect(trigger).toBeFocused()
  })

  test('opening and closing a history overlay keeps the scroll position', async ({ page }) => {
    await page.goto('/dev/ui')
    const trigger = page.getByRole('button', { name: 'History overlay' })
    await trigger.scrollIntoViewIfNeeded()
    const y = await page.evaluate(() => window.scrollY)
    expect(y).toBeGreaterThan(100)
    await trigger.click()
    await expect(page.getByRole('dialog', { name: 'New post' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
    await page.goBack()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
  })

  test('a direct load with overlay params opens it, and closing stays in the app', async ({ page }) => {
    await page.goto('/people')
    await page.goto('/people?view=compose')
    await expect(page.getByRole('dialog', { name: 'New post' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/people$/)
  })
})

/** Feed is the first nav item, so in RTL it sits at the right (start) edge. */
async function expectFeedAtStartEdge(page: Page, testInfo: TestInfo) {
  const nav = page.getByRole('navigation', { name: 'ראשי' })
  const viewport = page.viewportSize()!
  if (testInfo.project.name === 'phone') {
    const feed = (await nav.getByRole('link', { name: 'פיד' }).boundingBox())!
    const profile = (await nav.getByRole('button', { name: 'פרופיל' }).boundingBox())!
    // Tab bar: Feed is the right-most of the seven items, flush with the right edge; Post is the fifth of seven equal columns.
    expect(feed.x).toBeGreaterThan(profile.x)
    expect(Math.round(feed.x + feed.width)).toBe(viewport.width)
    const post = (await nav.getByRole('link', { name: 'פרסום' }).boundingBox())!
    expect(Math.abs(post.x + post.width / 2 - (viewport.width * 2.5) / 7)).toBeLessThanOrEqual(1)
  } else {
    // Top bar mirrored: the logo at the right (inline-start), the seven items at the left, Feed the right-most of them.
    const bar = page.getByRole('banner')
    const logo = (await bar.getByRole('link', { name: 'PromptPit' }).boundingBox())!
    const x = async (name: string | RegExp, role: 'link' | 'button') => (await bar.getByRole(role, { name, exact: true }).boundingBox())!.x
    const feed = await x('פיד', 'link')
    const people = await x('אנשים', 'link')
    // From 1120 px (the desktop project) Messages is the dock's list button; on the chat pages it is the link again.
    const messages = await x(/^הודעות/, 'button')
    const market = await x('שוק', 'link')
    const post = await x('פרסום', 'button')
    // Alerts also names its unread badge when there is one.
    const alerts = await x(/^התראות/, 'link')
    const me = await x('פרופיל', 'button')
    expect(logo.x).toBeGreaterThan(feed)
    expect(feed).toBeGreaterThan(people)
    expect(people).toBeGreaterThan(messages)
    expect(messages).toBeGreaterThan(market)
    expect(market).toBeGreaterThan(post)
    expect(post).toBeGreaterThan(alerts)
    expect(alerts).toBeGreaterThan(me)
    expect(feed).toBeLessThan(viewport.width / 2)
  }
}

// The widths of the top bar and the page columns (NETWORK §2): one column below 1120 px, three columns from it. They set
// their own viewport, so one project is enough.
for (const width of [640, 820, 1119, 1120]) {
  for (const [lang, names] of [['en', TOP_EN], ['he', TOP_HE]] as const) {
    test.describe(`top bar at ${width} px (${lang})`, () => {
      test.use({ lang, viewport: { width, height: 1180 } })

      test('is one row with every item, the right columns, and Post opens the dialog', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop', 'this test sets its own viewport')
        await page.goto('/')
        await expect(page.getByRole('navigation', { name: names.nav })).toBeVisible()
        await expectTopBar(page, names)
        await page.getByRole('banner').getByRole('button', { name: names.items[4], exact: true }).click()
        await expect(page.getByRole('dialog', { name: lang === 'en' ? 'New post' : 'פוסט חדש' })).toBeVisible()
        await page.goBack()
        await expect(page.getByRole('dialog')).toHaveCount(0)
      })
    })
  }
}

test.describe('language switch at runtime', () => {
  // No language is seeded: the app starts from the browser's, pinned to English so the OS locale is irrelevant.
  test.use({ lang: 'auto', locale: 'en-US' })

  test('switching to Hebrew then navigating to the feed is RTL with Feed at the right edge', async ({
    page,
  }, testInfo) => {
    await page.goto('/dev/ui')
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
    await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'עברית' }).click()
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    // Client-side navigation (no reload), then a reload to prove the choice was saved.
    await page.evaluate(() => {
      window.history.pushState(null, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(page.getByRole('heading', { level: 1, name: 'פיד' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'he')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expectFeedAtStartEdge(page, testInfo)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expectFeedAtStartEdge(page, testInfo)
  })
})

test.describe('app shell (Hebrew, RTL)', () => {
  test.use({ lang: 'he' })

  test('phone tab bar: seven items, every target at least 44 by 44, and no label wraps or clips', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'the tab bar is the phone layout (390 px)')
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'ראשי' })
    const items = nav.locator('a, button')
    await expectLinkNames(items, ['פיד', 'אנשים', 'הודעות', 'שוק', 'פרסום', 'התראות', 'פרופיל'])
    for (const item of await items.all()) {
      const box = (await item.boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
      const label = item.locator('[data-slot="nav-label"]')
      const labelBox = (await label.boundingBox())!
      // One line (11 px text, 1.35 line height), inside its item, and its text is not cut off.
      expect(labelBox.height).toBeLessThan(20)
      expect(labelBox.x).toBeGreaterThanOrEqual(box.x - 0.5)
      expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(box.x + box.width + 0.5)
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    expect(await noSidewaysScroll(page)).toBe(true)
  })

  test('top bar: no label wraps or clips from 640 px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'this test sets its own viewport')
    await page.setViewportSize({ width: 640, height: 900 })
    await page.goto('/')
    const items = page.getByRole('banner').getByRole('navigation', { name: 'ראשי' }).locator('a, button')
    await expect(items).toHaveCount(7)
    for (const item of await items.all()) {
      const label = item.locator('[data-slot="nav-label"]')
      expect((await label.boundingBox())!.height).toBeLessThan(20)
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    expect(await noSidewaysScroll(page)).toBe(true)
  })

  test('sets html lang/dir and puts Feed at the start (right) edge', async ({ page }, testInfo) => {
    await page.goto('/')
    const html = page.locator('html')
    await expect(html).toHaveAttribute('lang', 'he')
    await expect(html).toHaveAttribute('dir', 'rtl')
    await expect(page.getByRole('heading', { level: 1, name: 'פיד' })).toBeVisible()

    await expectFeedAtStartEdge(page, testInfo)
    if (testInfo.project.name === 'desktop') await expectTopBar(page, TOP_HE)
  })

  test('not-found and the compose dialog are translated', async ({ page }, testInfo) => {
    await page.goto('/nope')
    await expect(page.getByRole('heading', { level: 1, name: 'הדף לא נמצא' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'חזרה לפיד' })).toBeVisible()
    if (testInfo.project.name === 'desktop') {
      await page.getByRole('banner').getByRole('button', { name: 'פרסום' }).click()
      await expect(page.getByRole('dialog', { name: 'פוסט חדש' })).toBeVisible()
      await page.goBack()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
  })
})

test.describe('dark theme', () => {
  test.use({ theme: 'dark' })

  test('applies the dark class', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('html')).toHaveClass(/dark/)
    await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible()
  })
})

test.describe('signed out', () => {
  test.use({ account: 'none' })

  test('/welcome uses the auth layout without navigation', async ({ page }) => {
    await page.goto('/welcome')
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome to PromptPit' })).toBeVisible()
    await expect(page.getByRole('navigation')).toHaveCount(0)
  })
})
