import type { Page, TestInfo } from '@playwright/test'
import { expect, test } from './fixtures.ts'

const NAV_EN = ['Feed', 'People', 'Post', 'Alerts', 'Profile'] // the phone's five tabs

test.describe('app shell (English)', () => {
  test('phone shows five tab-bar items in order (Post in the middle); desktop shows the side nav', async ({ page }, testInfo) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible()
    const nav = page.getByRole('navigation', { name: 'Main' })
    await expect(nav).toHaveCount(1)

    if (testInfo.project.name === 'phone') {
      await expect(page.getByRole('banner').getByRole('link', { name: 'PromptPit' })).toBeVisible()
      const items = nav.locator('a')
      await expect(items).toHaveCount(5)
      await expect(items).toHaveText(NAV_EN)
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
      await expect(nav.getByRole('link', { name: 'Feed' })).toHaveCSS('color', 'rgb(124, 58, 237)')
      await expect(nav.getByRole('link', { name: 'People' })).not.toHaveCSS('color', 'rgb(124, 58, 237)')
      // The 52 px top bar carries the 38 px current-user avatar.
      const top = (await page.getByRole('banner').boundingBox())!
      expect(Math.round(top.height)).toBe(52)
      const avatar = (await page.getByRole('banner').locator('[data-slot="avatar"]').boundingBox())!
      expect(Math.round(avatar.width)).toBe(38)
      expect(await page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    } else {
      await expect(page.getByRole('banner')).toHaveCount(0)
      await expect(nav.getByRole('link', { name: 'PromptPit' })).toBeVisible()
      for (const label of ['Feed', 'People', 'Alerts', 'Profile']) {
        await expect(nav.getByRole('link', { name: label })).toBeVisible()
      }
      await expect(nav.getByRole('link', { name: 'Post' })).toHaveCount(0)
      await expect(nav.getByRole('button', { name: 'New post' })).toBeVisible()
      // Violet New post; the active row is on --brand-soft with violet text; the page is --page behind white cards.
      await expect(nav.getByRole('button', { name: 'New post' })).toHaveCSS('background-color', 'rgb(124, 58, 237)')
      await expect(nav.getByRole('link', { name: 'Feed' })).toHaveCSS('background-color', 'rgb(245, 243, 255)')
      await expect(nav.getByRole('link', { name: 'Feed' })).toHaveCSS('color', 'rgb(124, 58, 237)')
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(247, 248, 250)')
      const card = page.getByRole('heading', { name: 'Friend requests' }).locator('xpath=ancestor::section[1]')
      await expect(card).toHaveCSS('background-color', 'rgb(255, 255, 255)')
      await expect(card).toHaveCSS('border-radius', '16px')
      expect(await card.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none')
      await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Friend requests' })).toBeVisible()
      // The centre column is at most 640 px.
      const column = (await page.getByRole('heading', { level: 1, name: 'Feed' }).boundingBox())!
      expect(column.width).toBeLessThanOrEqual(640)
    }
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
    await nav.getByRole('link', { name: 'Profile' }).click()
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
      const nav = page.getByRole('navigation', { name: 'Main' })
      const post = nav.getByRole('button', { name: 'New post' })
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
      await page.locator('nav[aria-label="Main"]').getByRole('button', { name: 'New post', includeHidden: true }).evaluate((el) => (el as HTMLElement).click())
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

  test('/welcome uses the auth layout without navigation', async ({ page }) => {
    await page.goto('/welcome')
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome to PromptPit' })).toBeVisible()
    await expect(page.getByRole('navigation')).toHaveCount(0)
  })

  test('the skip link is first in tab order and moves focus to the main content', async ({ page }) => {
    await page.goto('/')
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
    // The replace-close path (a direct load has no pushed entry behind it).
    await page.goto('/dev/ui?view=compose')
    await expect(page.getByRole('dialog', { name: 'New post' })).toBeVisible()
    await page.evaluate((to) => window.scrollTo(0, to), y)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/dev\/ui$/)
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
  const feed = (await nav.getByRole('link', { name: 'פיד' }).boundingBox())!
  const profile = (await nav.getByRole('link', { name: 'פרופיל' }).boundingBox())!
  const viewport = page.viewportSize()!
  if (testInfo.project.name === 'phone') {
    // Tab bar: Feed is the right-most of the five items, flush with the right edge; Post stays in the middle.
    expect(feed.x).toBeGreaterThan(profile.x)
    expect(Math.round(feed.x + feed.width)).toBe(viewport.width)
    const post = (await nav.getByRole('link', { name: 'פרסום' }).boundingBox())!
    expect(Math.abs(post.x + post.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1)
  } else {
    // Desktop: the side nav is the right-hand column, so Feed sits right of centre.
    expect(feed.x).toBeGreaterThan(viewport.width / 2)
    const rail = (await page.getByRole('complementary').boundingBox())!
    expect(rail.x).toBeLessThan(feed.x)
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
  })

  test('not-found and the compose dialog are translated', async ({ page }, testInfo) => {
    await page.goto('/nope')
    await expect(page.getByRole('heading', { level: 1, name: 'הדף לא נמצא' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'חזרה לפיד' })).toBeVisible()
    if (testInfo.project.name === 'desktop') {
      await page.getByRole('navigation', { name: 'ראשי' }).getByRole('button', { name: 'פוסט חדש' }).click()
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
