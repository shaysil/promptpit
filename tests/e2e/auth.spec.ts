import type { Page } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { ACCOUNTS, E2E_ENV, PASSWORD } from './env.ts'
import { expect, test } from './fixtures.ts'

// `exact`: the show/hide button inside the field is named "Show password" (SIGN-IN.md §3).
async function signIn(page: Page, t: typeof en, email: string, password = PASSWORD) {
  await page.getByLabel(t.auth.email).fill(email)
  await page.getByLabel(t.auth.password, { exact: true }).fill(password)
  await page.getByRole('button', { name: t.auth.signIn, exact: true }).click()
}

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`sign-in and accounts (${lang})`, () => {
    test.use({ lang, account: 'none' })

    test('create an account, onboard, sign out and sign in again', async ({ page }, testInfo) => {
      const who = `${lang}-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}`
      const email = `new-${who}@e2e.test`

      await page.goto('/')
      await expect(page).toHaveURL(/\/welcome$/)
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
      await page.getByRole('link', { name: t.auth.create.link }).click()
      await page.getByLabel(t.auth.name).fill(`New ${who}`)
      await page.getByLabel(t.auth.email).fill(email)
      await page.getByLabel(t.auth.password, { exact: true }).fill(PASSWORD)
      await page.getByLabel(t.auth.create.inviteCode).fill(E2E_ENV.INVITE_CODE!)
      await page.getByRole('button', { name: t.auth.create.submit }).click()

      await expect(heading(page, t.auth.onboarding.title)).toBeVisible()
      await expect(page.getByLabel(t.auth.onboarding.handle)).toHaveValue(/^new-/)
      await page.getByRole('button', { name: t.auth.onboarding.submit }).click()
      await expect(heading(page, t.feed.title)).toBeVisible()

      await page.getByRole('button', { name: t.nav.profile, exact: true }).click()
      await page.getByRole('menuitem', { name: t.nav.myProfile }).click()
      await page.getByRole('link', { name: t.settings.title }).click()
      await page.getByRole('button', { name: t.auth.signOut }).click()
      await expect(heading(page, t.auth.welcome.title)).toBeVisible()
      await expect(page).toHaveURL(/\/welcome$/)

      await signIn(page, t, email)
      await expect(heading(page, t.feed.title)).toBeVisible()
    })

    test('sign out from the Profile menu', async ({ page, baseURL }, testInfo) => {
      // Its own account, made through the real routes (the cookie lands in this browser): signing out a shared one
      // would end the session the other specs use.
      const who = `menu-${lang}-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}`
      const headers = { Origin: baseURL! }
      const signUp = await page.request.post('/api/auth/sign-up/email', {
        headers,
        data: { name: `Menu ${who}`, email: `${who}@e2e.test`, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
      })
      expect(signUp.status()).toBe(200)
      const onboarding = await page.request.post('/api/data/me/onboarding', { headers, data: { handle: who } })
      expect(onboarding.status()).toBe(200)

      await page.goto('/people')
      await expect(heading(page, t.people.title)).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
      const trigger = page.getByRole('button', { name: t.nav.profile, exact: true })
      const anchor = (await trigger.boundingBox())!
      await trigger.click()
      const menu = page.getByRole('menu')
      const items = menu.getByRole('menuitem')
      await expect(items).toHaveText([t.nav.myProfile, t.settings.title, t.auth.signOut])
      // Polled: the menu grows into place.
      await expect
        .poll(async () => Math.round(Math.min(...(await Promise.all((await items.all()).map(async (i) => (await i.boundingBox())!.height))))))
        .toBeGreaterThanOrEqual(44)
      const box = (await menu.boundingBox())!
      const { width } = page.viewportSize()!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      // Lined up with the item's inline-end (a few px in from the screen edge at most), above the tab bar or below
      // the top bar's item.
      const gap = lang === 'he' ? box.x - anchor.x : anchor.x + anchor.width - (box.x + box.width)
      expect(Math.abs(gap)).toBeLessThanOrEqual(6)
      if (testInfo.project.name === 'phone') expect(box.y + box.height).toBeLessThanOrEqual(anchor.y)
      else expect(box.y).toBeGreaterThanOrEqual(anchor.y + anchor.height)
      expect(await page.evaluate((w) => document.documentElement.scrollWidth <= w, width)).toBe(true)

      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(trigger).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(items.first()).toBeFocused()

      await menu.getByRole('menuitem', { name: t.auth.signOut }).click()
      await expect(heading(page, t.auth.welcome.title)).toBeVisible()
      await expect(page).toHaveURL(/\/welcome$/)
      // The session is over, not just the screen.
      await page.goto('/people')
      await expect(page).toHaveURL(/\/welcome\?next=%2Fpeople$/)
    })

    test('a wrong password says so', async ({ page }, testInfo) => {
      // Its own email: failed sign-ins lock an email out, and these add up across languages, projects and retries.
      const email = `wrong-${lang}-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}@e2e.test`
      await page.goto('/welcome')
      await signIn(page, t, email, 'wrong-password')
      // The screen has an empty alert region too, waiting for a message.
      await expect(page.getByRole('alert').filter({ hasText: /./ })).toHaveText(t.auth.error.badCredentials)
      await expect(page).toHaveURL(/\/welcome$/)
      // The refused press keeps the focus: a button that is `disabled` while it waits would drop it to <body>.
      await expect(page.getByRole('button', { name: t.auth.signIn, exact: true })).toBeFocused()
    })

    test('a signed-out deep link comes back after signing in', async ({ page }) => {
      await page.goto('/people?x=1')
      await expect(page).toHaveURL(/\/welcome\?next=%2Fpeople%3Fx%3D1$/)
      await signIn(page, t, ACCOUNTS.member.email)
      await expect(heading(page, t.people.title)).toBeVisible()
      await expect(page).toHaveURL(/\/people\?x=1$/)
    })
  })
}
