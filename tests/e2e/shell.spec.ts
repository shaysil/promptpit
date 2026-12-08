import type { Locator, Page, TestInfo } from '@playwright/test'
import { expect, test } from './fixtures.ts'

const NAV_EN = ['Feed', 'People', 'Post', 'Alerts', 'Profile'] // the phone's five tabs

const BRAND = 'rgb(124, 58, 237)'

/** Link names in order (the Profile tab's avatar initials are hidden from assistive tech, so not part of the name). */
async function expectLinkNames(links: Locator, names: string[]) {
  await expect(links).toHaveCount(names.length)
  // The Alerts link's name also says how many are unread (a new account has the welcome friend request).
  const unread: Record<string, RegExp> = { Alerts: /^Alerts(, \d+ unread alerts?)?$/, 'התראות': /^התראות(, .+)?$/ }
  for (const [i, name] of names.entries()) await expect(links.nth(i)).toHaveAccessibleName(unread[name] ?? name)
}

const noSidewaysScroll = (page: Page) => page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)

/** The top bar from 640 px (SPEC §6.1): logo, three links, New post, the avatar; one row, nothing beside the content. */
async function expectTopBar(page: Page, names: { nav: string; links: string[]; newPost: string; profile: string }) {
  const bar = page.getByRole('banner')
  const nav = bar.getByRole('navigation', { name: names.nav })
  await expect(page.getByRole('navigation')).toHaveCount(1)
  await expect(page.getByRole('complementary')).toHaveCount(0)
  await expectLinkNames(nav.getByRole('link'), names.links)
  const logo = bar.getByRole('link', { name: 'PromptPit' })
  const post = bar.getByRole('button', { name: names.newPost })
  const me = bar.getByRole('link', { name: names.profile, exact: true })
  const row = [logo, ...(await nav.getByRole('link').all()), post, me]
  for (const item of row) {
    await expect(item).toBeVisible()
    const box = (await item.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(box.width).toBeGreaterThanOrEqual(44)
    // One row: every control is centred on the same line.
    expect(Math.abs(box.y + box.height / 2 - 32)).toBeLessThanOrEqual(1)
  }
  await expect(me).toHaveAttribute('href', '/u/me')
  await expect(post).toHaveCSS('background-color', BRAND)
  expect(Math.round((await bar.boundingBox())!.height)).toBe(65)
  // The content is centred and at most 1184 px wide.
  const viewport = page.viewportSize()!
  const main = (await page.getByRole('main').boundingBox())!
  expect(main.width).toBeLessThanOrEqual(1184)
  expect(Math.abs(main.x - (viewport.width - main.x - main.width))).toBeLessThanOrEqual(1)
  expect(await noSidewaysScroll(page)).toBe(true)
}

const TOP_EN = { nav: 'Main', links: ['Home', 'People', 'Alerts'], newPost: 'New post', profile: 'Profile' }
const TOP_HE = { nav: 'ראשי', links: ['בית', 'אנשים', 'התראות'], newPost: 'פוסט חדש', profile: 'פרופיל' }

test.describe('app shell (English)', () => {
  test('phone shows a logo-only top bar and five tabs (Post in the middle); desktop shows one top bar', async ({ page }, testInfo) => {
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
      const items = nav.locator('a')
      await expectLinkNames(items, NAV_EN)
      // Tab bar: every item at least 44x44, and the 64 px bar sits at the bottom edge.
      for (const item of await items.all()) {
        const box = (await item.boundingBox())!
        expect(box.width).toBeGreaterThanOrEqual(44)
        expect(box.height).toBeGreaterThanOrEqual(44)
      }
      const bar = (await nav.boundingBox())!
      expect(Math.round(bar.height)).toBe(64)
      expect(Math.round(bar.y + bar.height)).toBe(844)
      // A soft upward shadow on the white bar, and the active item (Feed) in violet.
      expect(await nav.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none')
      await expect(nav.getByRole('link', { name: 'Feed' })).toHaveCSS('color', BRAND)
      await expect(nav.getByRole('link', { name: 'People' })).not.toHaveCSS('color', BRAND)
      // The Profile tab carries the 28 px avatar, and its label lines up with the others.
      const avatar = (await nav.getByRole('link', { name: 'Profile' }).locator('[data-slot="avatar"]').boundingBox())!
      expect(Math.round(avatar.width)).toBe(28)
      expect(Math.round(avatar.height)).toBe(28)
      const labelY = async (name: string) => (await nav.getByText(name, { exact: true }).boundingBox())!.y
      expect(await labelY('Profile')).toBeCloseTo(await labelY('Feed'), 0)
      expect(Math.round((await banner.boundingBox())!.height)).toBe(52)
      expect(await noSidewaysScroll(page)).toBe(true)
    } else {
      await expectTopBar(page, TOP_EN)
      // The active link is on --brand-soft with violet text; the page is --page.
      await expect(nav.getByRole('link', { name: 'Home' })).toHaveCSS('background-color', 'rgb(245, 243, 255)')
      await expect(nav.getByRole('link', { name: 'Home' })).toHaveCSS('color', BRAND)
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(247, 248, 250)')
      expect(Math.round((await page.getByRole('main').boundingBox())!.width)).toBe(1184)
      // The logo and the page content start on the same line. (The feed's heading is for screen readers only.)
      const logo = (await page.getByRole('banner').getByRole('link', { name: 'PromptPit' }).boundingBox())!
      const contentStart = await page.getByRole('main').evaluate((el) => el.getBoundingClientRect().x + parseFloat(getComputedStyle(el).paddingLeft))
      expect(Math.round(logo.x)).toBe(Math.round(contentStart))
    }
  })

  test('tapping Home (the Feed tab) on the home screen scrolls to the top and keeps the URL', async ({ page }, testInfo) => {
    await page.goto('/?tab=friends')
    await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible()
    // The feed is a placeholder until M3, so stand in for a long page.
    await page.evaluate(() => {
      const filler = document.createElement('div')
      filler.style.height = '2000px'
      document.querySelector('main')!.append(filler)
      window.scrollTo(0, 800)
    })
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(800)
    const name = testInfo.project.name === 'phone' ? 'Feed' : 'Home'
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await expect(page).toHaveURL(/\/\?tab=friends$/)
  })

  test('there is no floating New post button; the phone Post tab is a plain tab-bar link to /compose', async ({ page }, testInfo) => {
    await page.goto('/')
    await expect(page.getByRole('link', { name: 'New post' })).toHaveCount(0)
    if (testInfo.project.name === 'phone') {
      const post = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Post' })
      await expect(post).toHaveAttribute('href', '/compose')
      // Nothing is fixed to the viewport apart from the tab bar.
      const fixed = await page.evaluate(
        () => [...document.querySelectorAll('body *')].filter((el) => getComputedStyle(el).position === 'fixed').map((el) => el.tagName + ':' + (el.getAttribute('aria-label') ?? '')),
      )
      expect(fixed.every((f) => f.startsWith('NAV:'))).toBe(true)
      // Every main screen has the five tabs.
      for (const path of ['/people', '/alerts', '/u/me', '/settings']) {
        await page.goto(path)
        await expect(page.getByRole('navigation', { name: 'Main' }).locator('a')).toHaveCount(5)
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

  test('nav items navigate and mark the current page', async ({ page }) => {
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'Main' })
    await nav.getByRole('link', { name: 'People' }).click()
    await expect(page).toHaveURL(/\/people$/)
    await expect(page.getByRole('heading', { level: 1, name: 'People' })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'People' })).toHaveAttribute('aria-current', 'page')
    await nav.getByRole('link', { name: 'Alerts' }).click()
    await expect(page).toHaveURL(/\/alerts$/)
    // Profile is a tab on phones and the avatar in the top bar elsewhere.
    await page.getByRole('link', { name: 'Profile', exact: true }).click()
    await expect(page).toHaveURL(/\/u\/me$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible()
  })

  test('Post goes to /compose on phones and New post opens the compose dialog once elsewhere', async ({ page }, testInfo) => {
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
      const post = page.getByRole('banner').getByRole('button', { name: 'New post' })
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
      await page.locator('header:has(nav[aria-label="Main"])').getByRole('button', { name: 'New post', includeHidden: true }).evaluate((el) => (el as HTMLElement).click())
      await expect(page.getByRole('dialog')).toHaveCount(1)
      await expect(page).toHaveURL(/\/people\?view=compose$/)
    }
  })

  test('an unknown ?view= leaves the page and its tab bar alone on phones', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'the tab bar is the phone layout')
    await page.goto('/people?view=likers')
    await expect(page.getByRole('heading', { level: 1, name: 'People' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Main' }).locator('a')).toHaveCount(5)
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

/** Feed/Home is the first nav item, so in RTL it sits at the right (start) edge. */
async function expectFeedAtStartEdge(page: Page, testInfo: TestInfo) {
  const nav = page.getByRole('navigation', { name: 'ראשי' })
  const viewport = page.viewportSize()!
  if (testInfo.project.name === 'phone') {
    const feed = (await nav.getByRole('link', { name: 'פיד' }).boundingBox())!
    const profile = (await nav.getByRole('link', { name: 'פרופיל' }).boundingBox())!
    // Tab bar: Feed is the right-most of the five items, flush with the right edge; Post stays in the middle.
    expect(feed.x).toBeGreaterThan(profile.x)
    expect(Math.round(feed.x + feed.width)).toBe(viewport.width)
    const post = (await nav.getByRole('link', { name: 'פרסום' }).boundingBox())!
    expect(Math.abs(post.x + post.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1)
  } else {
    // Top bar mirrored: logo at the right, then בית; New post and the avatar at the left (inline-end).
    const logo = (await page.getByRole('banner').getByRole('link', { name: 'PromptPit' }).boundingBox())!
    const home = (await nav.getByRole('link', { name: 'בית' }).boundingBox())!
    const post = (await page.getByRole('banner').getByRole('button', { name: 'פוסט חדש' }).boundingBox())!
    const me = (await page.getByRole('banner').getByRole('link', { name: 'פרופיל' }).boundingBox())!
    expect(logo.x).toBeGreaterThan(home.x)
    expect(home.x).toBeGreaterThan(viewport.width / 2)
    expect(post.x + post.width).toBeLessThan(viewport.width / 2)
    expect(me.x).toBeLessThan(post.x)
  }
}

// The two other widths of the top bar. They set their own viewport, so one project is enough.
for (const width of [640, 820]) {
  for (const [lang, names] of [['en', TOP_EN], ['he', TOP_HE]] as const) {
    test.describe(`top bar at ${width} px (${lang})`, () => {
      test.use({ lang, viewport: { width, height: 1180 } })

      test('is one row with every control, and New post opens the dialog', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop', 'this test sets its own viewport')
        await page.goto('/')
        await expect(page.getByRole('navigation', { name: names.nav })).toBeVisible()
        await expectTopBar(page, names)
        await page.getByRole('banner').getByRole('button', { name: names.newPost }).click()
        await expect(page.getByRole('dialog', { name: names.newPost })).toBeVisible()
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
      await page.getByRole('banner').getByRole('button', { name: 'פוסט חדש' }).click()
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
