import type { Page } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { ACCOUNTS, E2E_ENV, PASSWORD } from './env.ts'
import { expect, test } from './fixtures.ts'

async function signIn(page: Page, t: typeof en, email: string, password = PASSWORD) {
  await page.getByLabel(t.auth.email).fill(email)
  await page.getByLabel(t.auth.password).fill(password)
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
      await page.getByLabel(t.auth.password).fill(PASSWORD)
      await page.getByLabel(t.auth.create.inviteCode).fill(E2E_ENV.INVITE_CODE!)
      await page.getByRole('button', { name: t.auth.create.submit }).click()

      await expect(heading(page, t.auth.onboarding.title)).toBeVisible()
      await expect(page.getByLabel(t.auth.onboarding.handle)).toHaveValue(/^new-/)
      await page.getByRole('button', { name: t.auth.onboarding.submit }).click()
      await expect(heading(page, t.feed.title)).toBeVisible()

      await page.getByRole('link', { name: t.nav.profile, exact: true }).click()
      await page.getByRole('link', { name: t.settings.title }).click()
      await page.getByRole('button', { name: t.auth.signOut }).click()
      await expect(heading(page, t.auth.welcome.title)).toBeVisible()
      await expect(page).toHaveURL(/\/welcome$/)

      await signIn(page, t, email)
      await expect(heading(page, t.feed.title)).toBeVisible()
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
