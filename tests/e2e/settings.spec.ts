// Settings and profile editing (SPEC §6.11, §6.9, §6.12, NETWORK §2) on the phone (390 px) and desktop (1280 px)
// projects, in English and Hebrew. Every change is made on an account of its own (made through the real routes), so
// the shared member and admin the other specs sign in as stay as they are.
import type { APIRequestContext, Page, TestInfo } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { ACCOUNTS, E2E_ENV, PASSWORD } from './env.ts'
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

/** A new account, signed in on `api` (its cookie jar); the page's own session is left alone unless `api` is `page.request`. */
async function makeAccount(api: APIRequestContext, baseURL: string, who: string) {
  const headers = { Origin: baseURL }
  const email = `${who}@e2e.test`
  const signUp = await api.post('/api/auth/sign-up/email', {
    headers,
    data: { name: `Set ${who}`, email, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
  })
  expect(signUp.status()).toBe(200)
  const onboarding = await api.post('/api/data/me/onboarding', { headers, data: { handle: who } })
  expect(onboarding.status()).toBe(200)
  return { email, handle: who, name: `Set ${who}` }
}

const who = (prefix: string, lang: string, info: TestInfo) =>
  `${prefix}-${lang}-${info.project.name}-${info.repeatEachIndex}-${info.retry}`
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`settings (${lang})`, () => {
    test.use({ lang, account: 'none' })

    const card = (page: Page, name: string) => page.locator('section', { has: page.getByRole('heading', { level: 2, name }) })

    test('Edit profile opens Settings at the Profile section, in one 560 px column', async ({ page, baseURL }, testInfo) => {
      const me = await makeAccount(page.request, baseURL!, who('anchor', lang, testInfo))
      await page.goto(`/u/${me.handle}`)
      await page.locator('[data-slot="profile-header"]').getByRole('link', { name: t.profile.edit }).click()
      await expect(page).toHaveURL(/\/settings#profile$/)
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
      await expect(page.getByRole('heading', { level: 1, name: t.settings.title })).toBeVisible()
      // The section's heading has the focus, and the section is in view.
      await expect(page.getByRole('heading', { level: 2, name: t.profile.title })).toBeFocused()
      await expect(card(page, t.profile.title)).toBeInViewport()

      const phone = testInfo.project.name === 'phone'
      const width = page.viewportSize()!.width
      const column = (await card(page, t.profile.title).boundingBox())!
      // Full-bleed on the phone, like the post cards.
      if (phone) expect(column.width).toBe(width)
      else {
        expect(column.width).toBe(560)
        expect(Math.abs(column.x - (width - column.x - column.width))).toBeLessThanOrEqual(1)
      }
      expect(await noSidewaysScroll(page)).toBe(true)
      // Cards stack in the order of SPEC §6.11.
      const titles = await page.locator('[data-slot="settings"] > section h2').allTextContents()
      // (A Connected sign-ins card follows when the server has a provider.)
      expect(titles.slice(0, 7)).toEqual([
        t.profile.title,
        t.settings.language.title,
        t.settings.theme.title,
        t.alerts.title,
        t.settings.privacy.title,
        t.settings.install.title,
        t.settings.account.title,
      ])
      expect(await smallTargets(page)).toEqual([])
    })

    for (const anchor of ['language', 'theme', 'alerts', 'privacy', 'install', 'account'] as const) {
      test(`#${anchor} scrolls to its section`, async ({ page, baseURL }, testInfo) => {
        await makeAccount(page.request, baseURL!, who(`a-${anchor}`, lang, testInfo))
        await page.goto(`/settings#${anchor}`)
        await expect(page.locator(`section#${anchor}`).getByRole('heading', { level: 2 })).toBeFocused()
        await expect(page.locator(`section#${anchor}`)).toBeInViewport()
      })
    }

    test('edits the profile: saved, kept after a reload, and a taken handle says so', async ({ page, baseURL }, testInfo) => {
      const me = await makeAccount(page.request, baseURL!, who('edit', lang, testInfo))
      await page.goto('/settings#profile')
      const profile = card(page, t.profile.title)
      const name = profile.getByLabel(t.profile.form.name, { exact: true })
      await expect(name).toHaveValue(me.name)
      await name.fill('Dana דנה')
      await profile.getByLabel(t.profile.form.bio).fill('Builds things')
      await expect(profile.getByText(t.profile.form.bioCount.replace('{{used}}', '13').replace('{{max}}', '160'))).toBeVisible()
      await profile.getByLabel(t.profile.form.website).fill('https://example.com')
      await profile.getByRole('button', { name: t.common.save }).click()
      await expect(profile.getByRole('status')).toHaveText(t.profile.form.saved)
      await page.reload()
      await expect(card(page, t.profile.title).getByLabel(t.profile.form.name, { exact: true })).toHaveValue('Dana דנה')
      await expect(card(page, t.profile.title).getByLabel(t.profile.form.bio)).toHaveValue('Builds things')

      // The header shows it.
      await page.goto(`/u/${me.handle}`)
      const header = page.locator('[data-slot="profile-header"]')
      await expect(header.getByRole('heading', { level: 2, name: 'Dana דנה' })).toBeVisible()
      await expect(header.getByText('Builds things')).toBeVisible()

      // Someone else's handle.
      await page.goto('/settings#profile')
      const handle = card(page, t.profile.title).getByLabel(t.profile.form.handle, { exact: true })
      await handle.fill(ACCOUNTS.member.handle)
      await card(page, t.profile.title).getByRole('button', { name: t.common.save }).click()
      await expect(card(page, t.profile.title).getByRole('alert')).toHaveText(t.auth.error.handleTaken)
      await expect(handle).toHaveAttribute('aria-invalid', 'true')
      await expect(card(page, t.profile.title).getByRole('button', { name: t.common.save })).toBeFocused()
      // Too short, caught before anything is sent.
      await handle.fill('ab')
      await card(page, t.profile.title).getByRole('button', { name: t.common.save }).click()
      await expect(card(page, t.profile.title).getByRole('alert')).toHaveText(t.auth.error.handleInvalid)
    })

    test('the language switches at once and stays after a reload', async ({ page, baseURL }, testInfo) => {
      await makeAccount(page.request, baseURL!, who('lang', lang, testInfo))
      await page.goto('/settings')
      const other = lang === 'en' ? 'he' : 'en'
      const o = other === 'he' ? he : en
      const group = card(page, t.settings.language.title)
      await expect(group.getByRole('button', { name: t.settings.language[lang] })).toHaveAttribute('aria-pressed', 'true')
      await group.getByRole('button', { name: t.settings.language[other] }).click()
      await expect(page.locator('html')).toHaveAttribute('dir', other === 'he' ? 'rtl' : 'ltr')
      await expect(page.getByRole('heading', { level: 1, name: o.settings.title })).toBeVisible()
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('dir', other === 'he' ? 'rtl' : 'ltr')
      await expect(page.getByRole('heading', { level: 1, name: o.settings.title })).toBeVisible()
      await expect(
        card(page, o.settings.language.title).getByRole('button', { name: o.settings.language[other] }),
      ).toHaveAttribute('aria-pressed', 'true')
    })

    test('the theme switches at once and stays after a reload', async ({ page, baseURL }, testInfo) => {
      await makeAccount(page.request, baseURL!, who('theme', lang, testInfo))
      await page.goto('/settings')
      await expect(page.locator('html')).not.toHaveClass(/dark/)
      await card(page, t.settings.theme.title).getByRole('button', { name: t.settings.theme.dark }).click()
      await expect(page.locator('html')).toHaveClass(/dark/)
      await page.reload()
      await expect(page.locator('html')).toHaveClass(/dark/)
      await expect(
        card(page, t.settings.theme.title).getByRole('button', { name: t.settings.theme.dark }),
      ).toHaveAttribute('aria-pressed', 'true')
      await card(page, t.settings.theme.title).getByRole('button', { name: t.settings.theme.light }).click()
      await expect(page.locator('html')).not.toHaveClass(/dark/)
    })

    test('an alert switch is saved on the server', async ({ page, baseURL }, testInfo) => {
      await makeAccount(page.request, baseURL!, who('set-alerts', lang, testInfo))
      await page.goto('/settings')
      const likes = card(page, t.alerts.title).getByRole('switch', { name: t.settings.alerts.like })
      await expect(likes).toBeChecked()
      await likes.click()
      await expect(likes).not.toBeChecked()
      await page.reload()
      await expect(card(page, t.alerts.title).getByRole('switch', { name: t.settings.alerts.like })).not.toBeChecked()
      await expect(card(page, t.alerts.title).getByRole('switch', { name: t.settings.alerts.comment })).toBeChecked()
    })

    test('changes the password, and the new one signs in', async ({ page, baseURL }, testInfo) => {
      const me = await makeAccount(page.request, baseURL!, who('pw', lang, testInfo))
      await page.goto('/settings#account')
      const account = card(page, t.settings.account.title)
      const current = account.getByLabel(t.settings.account.currentPassword)
      const next = account.getByLabel(t.settings.account.newPassword)
      const submit = account.getByRole('button', { name: t.settings.account.changePassword })

      // Too short, then not the current one.
      await current.fill(PASSWORD)
      await next.fill('1234567')
      await submit.click()
      await expect(account.getByRole('alert')).toHaveText(t.auth.error.weakPassword)
      await current.fill('not-the-password')
      await next.fill('brand-new-pass-1')
      await submit.click()
      await expect(account.getByRole('alert')).toHaveText(t.settings.account.wrongPassword)
      await expect(current).toHaveAttribute('aria-invalid', 'true')

      await current.fill(PASSWORD)
      await submit.click()
      await expect(account.getByRole('status')).toHaveText(t.settings.account.passwordChanged)
      await expect(current).toHaveValue('')

      // Sign out, and the new password is the one that works.
      await account.getByRole('button', { name: t.auth.signOut }).click()
      await expect(page.getByRole('heading', { level: 1, name: t.auth.welcome.title })).toBeVisible()
      await page.getByLabel(t.auth.email).fill(me.email)
      await page.getByLabel(t.auth.password, { exact: true }).fill('brand-new-pass-1')
      await page.getByRole('button', { name: t.auth.signIn, exact: true }).click()
      await expect(page.getByRole('heading', { level: 1, name: t.feed.title })).toBeVisible()
    })

    test('a member has no Accounts card', async ({ page, baseURL }, testInfo) => {
      await makeAccount(page.request, baseURL!, who('plain', lang, testInfo))
      await page.goto('/settings')
      await expect(card(page, t.settings.account.title)).toBeVisible()
      await expect(page.getByRole('heading', { level: 2, name: t.settings.accounts.title })).toHaveCount(0)
      await expect(page.locator('#accounts')).toHaveCount(0)
    })
  })

  test.describe(`settings as the admin (${lang})`, () => {
    test.use({ lang, account: 'admin' })

    test('resets a member\'s password, and the member signs in with the new one', async ({ page, baseURL, playwright }, testInfo) => {
      // The member is made in a context of its own: signing up on the admin's page would replace the admin's session.
      const memberApi = await playwright.request.newContext({ baseURL })
      const member = await makeAccount(memberApi, baseURL!, who('reset', lang, testInfo))
      await page.goto('/settings#accounts')
      const accounts = page.locator('section#accounts')
      await expect(accounts.getByRole('heading', { level: 2, name: t.settings.accounts.title })).toBeFocused()
      const row = accounts.getByRole('listitem').filter({ hasText: member.email })
      await row.getByRole('button', { name: t.settings.accounts.reset, exact: false }).first().click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel(t.settings.accounts.newPassword).fill('reset-by-admin-1')
      await dialog.getByRole('button', { name: t.settings.accounts.setPassword }).click()
      await expect(dialog.getByText(t.settings.accounts.resetDone)).toBeVisible()
      await expect(dialog.getByText('reset-by-admin-1')).toBeVisible()
      await dialog.getByRole('button', { name: t.common.close }).click()

      const headers = { Origin: baseURL! }
      const login = (password: string) =>
        memberApi.post('/api/auth/sign-in/email', { headers, data: { email: member.email, password } })
      expect((await login(PASSWORD)).status()).toBe(401)
      expect((await login('reset-by-admin-1')).status()).toBe(200)
      await memberApi.dispose()
    })
  })
}
