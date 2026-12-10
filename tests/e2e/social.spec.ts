// GitHub and Google sign-in up to the provider's page (SPEC §6.2) and blocking a member (§6.12). No real provider is
// ever called: `stubProviders` answers for both. The e2e server's client ids are the fake ones in .env.e2e.
import type { BrowserContext, Page } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { E2E_ENV, PASSWORD } from './env.ts'
import { expect, test } from './fixtures.ts'

const PROVIDERS = {
  github: { origin: 'https://github.com', clientId: E2E_ENV.GITHUB_CLIENT_ID, secret: E2E_ENV.GITHUB_CLIENT_SECRET },
  google: { origin: 'https://accounts.google.com', clientId: E2E_ENV.GOOGLE_CLIENT_ID, secret: E2E_ENV.GOOGLE_CLIENT_SECRET },
} as const
type Provider = keyof typeof PROVIDERS

const STUB = 'Provider stub'

/** Answers every request to either provider, so none leaves the machine. Returns the addresses asked for. */
async function stubProviders(context: BrowserContext) {
  const asked: string[] = []
  await context.route(/^https:\/\/(github\.com|accounts\.google\.com)\//, (route) => {
    asked.push(route.request().url())
    return route.fulfill({ contentType: 'text/html', body: `<link rel="icon" href="data:,"><h1>${STUB}</h1>` })
  })
  return asked
}

async function expectProviderPage(page: Page, provider: Provider) {
  const { origin, clientId, secret } = PROVIDERS[provider]
  await expect(page.getByRole('heading', { name: STUB })).toBeVisible()
  const url = new URL(page.url())
  expect(url.origin).toBe(origin)
  expect(clientId).toBe(`e2e-${provider}`)
  expect(url.searchParams.get('client_id')).toBe(clientId)
  expect(url.searchParams.get('redirect_uri')).toBe(`${E2E_ENV.BETTER_AUTH_URL}/api/auth/callback/${provider}`)
  expect(url.href).not.toContain(secret)
}

// Against the set viewport: a phone widens `window.innerWidth` to fit content that overflows.
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

/** The screen has empty alert regions too, waiting for a message. */
const alertText = (page: Page) => page.getByRole('alert').filter({ hasText: /./ })

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`GitHub and Google (${lang})`, () => {
    test.use({ lang, account: 'none' })

    for (const provider of Object.keys(PROVIDERS) as Provider[]) {
      test(`Sign in leaves for ${provider} with the app's own client id and callback`, async ({ page }) => {
        await stubProviders(page.context())
        await page.goto('/welcome')
        await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
        const button = page.getByRole('button', { name: t.auth.social[provider] })
        await expect(button).toBeVisible()
        expect(await noSidewaysScroll(page)).toBe(true)
        await button.click()
        await expectProviderPage(page, provider)
      })
    }

    // SIGN-IN.md §2, §3: one row of equal 48 px buttons under the form's own button, and no decoration (Pit, confetti)
    // over the form or the language toggle.
    test('the provider buttons sit side by side under Sign in, and nothing covers the form or the toggle', async ({ page }) => {
      await page.goto('/welcome')
      const submit = page.getByRole('button', { name: t.auth.signIn, exact: true })
      const github = page.getByRole('button', { name: t.auth.social.github })
      const google = page.getByRole('button', { name: t.auth.social.google })
      await expect(google).toBeVisible()
      await expect(github).toContainText('GitHub')
      await expect(google).toContainText('Google')
      const [s, a, b] = await Promise.all([submit, github, google].map(async (button) => (await button.boundingBox())!))
      expect(Math.abs(a!.y - b!.y)).toBeLessThanOrEqual(1)
      expect(Math.abs(a!.width - b!.width)).toBeLessThanOrEqual(1)
      expect(Math.round(a!.height)).toBe(48)
      expect(a!.y).toBeGreaterThanOrEqual(s!.y + s!.height)

      const toggle = page.getByRole('button', { name: t.settings.language[lang === 'he' ? 'en' : 'he'], exact: true })
      const targets = [page.getByLabel(t.auth.email), page.getByLabel(t.auth.password, { exact: true }), submit, github, google, toggle]
      for (const target of targets) {
        await target.scrollIntoViewIfNeeded()
        const box = (await target.boundingBox())!
        const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
        // What a press at its centre lands on is the control itself.
        expect(await target.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), center)).toBe(true)
      }
      expect(await noSidewaysScroll(page)).toBe(true)
    })

    test('Create account stays put on a wrong invite code and leaves with the right one', async ({ page }) => {
      const asked = await stubProviders(page.context())
      await page.goto('/welcome/create')
      const code = page.getByLabel(t.auth.create.inviteCode)
      const button = page.getByRole('button', { name: t.auth.social.github })
      await code.fill('not-the-code')
      await button.click()
      await expect(alertText(page)).toHaveText(t.auth.error.badInvite)
      await expect(page).toHaveURL(/\/welcome\/create$/)
      await expect(button).toBeEnabled()
      // The press keeps the focus: a button that is `disabled` while it waits would drop it to <body>.
      await expect(button).toBeFocused()
      expect(asked).toEqual([])
      expect(await noSidewaysScroll(page)).toBe(true)

      await code.fill(E2E_ENV.INVITE_CODE!)
      await button.click()
      await expectProviderPage(page, 'github')
    })
  })

  test.describe(`blocking a member (${lang})`, () => {
    test.use({ lang, account: 'admin' })

    test('a blocked member is signed out and refused until unblocked', async ({ page, browser, playwright, baseURL }, testInfo) => {
      const who = `${lang}-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}`
      const email = `block-${who}@e2e.test`

      // A fresh member, signed up and onboarded through the real routes.
      const api = await playwright.request.newContext({
        baseURL,
        extraHTTPHeaders: { Origin: baseURL! },
        storageState: { cookies: [], origins: [] },
      })
      const signUp = await api.post('/api/auth/sign-up/email', {
        data: { name: `Block ${who}`, email, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
      })
      expect(signUp.status()).toBe(200)
      const onboarding = await api.post('/api/data/me/onboarding', { data: { handle: `block-${who}` } })
      expect(onboarding.status()).toBe(200)
      const { cookies } = await api.storageState()
      await api.dispose()

      // Their own browser, still signed in.
      const memberContext = await browser.newContext({
        storageState: {
          cookies,
          origins: [
            {
              origin: baseURL!,
              localStorage: [{ name: 'pp.ui', value: JSON.stringify({ theme: 'light', language: lang }) }],
            },
          ],
        },
      })
      await stubProviders(memberContext)
      const member = await memberContext.newPage()
      await member.goto('/settings')
      await expect(heading(member, t.settings.title)).toBeVisible()

      await stubProviders(page.context())
      await page.goto('/settings')
      const row = page.getByRole('listitem').filter({ hasText: email })
      // The labels carry the name; the words before it tell Block from Unblock.
      const action = (label: string) => row.getByRole('button', { name: new RegExp(`^${label.split('{{name}}')[0]}`) })
      await action(t.settings.accounts.blockNamed).click()
      expect(await noSidewaysScroll(page)).toBe(true)
      await page.getByRole('dialog').getByRole('button', { name: t.settings.accounts.block, exact: true }).click()
      await expect(row.getByText(t.settings.accounts.blocked, { exact: true })).toBeVisible()
      expect(await noSidewaysScroll(page)).toBe(true)

      const signIn = async () => {
        await member.getByLabel(t.auth.email).fill(email)
        // `exact`: the show/hide button inside the field is named "Show password".
        await member.getByLabel(t.auth.password, { exact: true }).fill(PASSWORD)
        await member.getByRole('button', { name: t.auth.signIn, exact: true }).click()
      }
      await member.reload()
      await expect(heading(member, t.auth.welcome.title)).toBeVisible()
      await signIn()
      await expect(alertText(member)).toHaveText(t.auth.error.blocked)
      await expect(member).toHaveURL(/\/welcome(\?|$)/)
      expect(await noSidewaysScroll(member)).toBe(true)

      await action(t.settings.accounts.unblockNamed).click()
      await expect(row.getByText(t.settings.accounts.blocked, { exact: true })).toBeHidden()
      await signIn()
      await expect(heading(member, t.settings.title)).toBeVisible()
      expect(await noSidewaysScroll(member)).toBe(true)
      await memberContext.close()
    })
  })
}
