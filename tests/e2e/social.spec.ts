// GitHub and Google sign-in up to the provider's page (SPEC §6.2) and blocking a member (§6.12). No real provider is
// ever called: `stubProviders` answers for both. The e2e server's client ids are the fake ones in .env.e2e.
import type { BrowserContext, Locator, Page } from '@playwright/test'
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

interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}
const meets = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** Where an element (or, with `text`, its text) is on the page, in document coordinates. */
const rectOf = (target: Locator, text = false) =>
  target.evaluate((el, ofText) => {
    let r: DOMRect
    if (ofText) {
      const range = document.createRange()
      range.selectNodeContents(el)
      r = range.getBoundingClientRect()
    } else r = el.getBoundingClientRect()
    return { left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY }
  }, text)

/**
 * The drawn shapes that must stay clear of the form and the toggle (SIGN-IN.md §5, §6): each part of the Pit on screen
 * and each confetti piece. The shapes behind the card (`data-decor="backdrop"`) sit there on purpose.
 * Each shape counts only where it is painted: an SVG that clips (`overflow: hidden`) paints nothing outside its own box,
 * and the walking Pit's ground dashes run past that box on both sides so the sliding loop has no seam (MASCOT.md §5).
 */
const decorShapes = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        'svg[data-expression] g[data-pit] > *, svg[data-expression] [data-pit]:not(g), [data-decor="confetti"] > *',
      ),
    ]
      .map((el) => {
        const r = el.getBoundingClientRect()
        const svg = el.closest('svg')
        if (svg === null || svg === el || getComputedStyle(svg).overflow === 'visible') return r
        const clip = svg.getBoundingClientRect()
        const left = Math.max(r.left, clip.left)
        const top = Math.max(r.top, clip.top)
        return new DOMRect(left, top, Math.min(r.right, clip.right) - left, Math.min(r.bottom, clip.bottom) - top)
      })
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY })),
  )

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

    // SIGN-IN.md §2, §3, §5, §6 on both pages, at two widths per project (phone 320 and 390, desktop 1024 and 1280).
    for (const path of ['/welcome', '/welcome/create'] as const) {
      test(`${path}: provider row, card, toggle and decoration keep their places`, async ({ page }, testInfo) => {
        await page.goto(path)
        await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
        const submit = page.getByRole('button', { name: path === '/welcome' ? t.auth.signIn : t.auth.create.submit, exact: true })
        const github = page.getByRole('button', { name: t.auth.social.github })
        const google = page.getByRole('button', { name: t.auth.social.google })
        const toggle = page.getByRole('button', { name: t.settings.language[lang === 'he' ? 'en' : 'he'], exact: true })
        const fields = [t.auth.email, t.auth.password].map((label) => page.getByLabel(label, { exact: true }))
        await expect(google).toBeVisible()
        await expect(github).toContainText('GitHub')
        await expect(google).toContainText('Google')

        const height = page.viewportSize()!.height
        for (const width of testInfo.project.name === 'phone' ? [320, 390] : [1024, 1280]) {
          await page.setViewportSize({ width, height })
          await page.evaluate(() => window.scrollTo(0, 0))
          const at = `${width} px`

          // One row of equal 48 px buttons under the form's own button.
          const [s, a, b] = await Promise.all([submit, github, google].map((button) => rectOf(button)))
          expect(Math.abs(a!.top - b!.top), at).toBeLessThanOrEqual(1)
          expect(Math.abs(a!.right - a!.left - (b!.right - b!.left)), at).toBeLessThanOrEqual(1)
          expect(Math.round(a!.bottom - a!.top), at).toBe(48)
          expect(a!.top, at).toBeGreaterThanOrEqual(s!.bottom)

          // The card: 480 px from 1024 px (it never gives way to the art side), the width less 16 px margins on phones.
          const card = await rectOf(page.getByRole('main'))
          expect(Math.round(card.right - card.left), at).toBe(width >= 1024 ? 480 : width - 32)

          // The toggle: a 44 px target whose text ends 28 px in from the page's inline-end side.
          const box = await rectOf(toggle)
          const text = await rectOf(toggle, true)
          expect(box.bottom - box.top, at).toBeGreaterThanOrEqual(44)
          expect(Math.abs((lang === 'he' ? text.left : width - text.right) - 28), at).toBeLessThanOrEqual(3)

          // Pit faces the same way in both languages: its head is to the right of its body.
          const facing = await page.evaluate(() => {
            const pit = [...document.querySelectorAll('svg[data-expression]')].find((svg) => svg.getBoundingClientRect().width > 0)!
            const centre = (part: string) => {
              const r = pit.querySelector(`[data-pit="${part}"]`)!.getBoundingClientRect()
              return r.left + r.width / 2
            }
            return centre('head') - centre('body')
          })
          expect(facing, at).toBeGreaterThan(0)

          // No drawn part of Pit or the confetti meets the toggle or a control of the form.
          const shapes = await decorShapes(page)
          expect(shapes.length, at).toBeGreaterThan(0)
          for (const target of [toggle, ...fields, submit, github, google]) {
            const r = await rectOf(target)
            for (const shape of shapes) expect(meets(shape, r), `${at}: ${JSON.stringify(shape)} meets ${String(target)}`).toBe(false)
          }
          // And a press at the centre of each lands on the control itself.
          for (const target of [toggle, ...fields, submit, github, google]) {
            await target.scrollIntoViewIfNeeded()
            const r = (await target.boundingBox())!
            const centre = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
            expect(await target.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), centre), at).toBe(true)
          }
          expect(await noSidewaysScroll(page), at).toBe(true)
        }
      })

      // The field is left to right in both languages, so the button sits at its right and the text never runs under it.
      test(`${path}: the show/hide button stays clear of the typed password`, async ({ page }) => {
        await page.goto(path)
        const field = page.getByLabel(t.auth.password, { exact: true })
        await field.fill('pitpitpit1-pitpitpit2-pitpitpit3')
        const toggle = page.getByRole('button', { name: new RegExp(`^(${t.auth.showPassword}|${t.auth.hidePassword})$`) })
        for (const name of [t.auth.showPassword, t.auth.hidePassword]) {
          await expect(toggle).toHaveAccessibleName(name)
          const textArea = await field.evaluate((el) => {
            const r = el.getBoundingClientRect()
            const css = getComputedStyle(el)
            const px = (value: string) => Number.parseFloat(value) || 0
            return {
              left: r.left + px(css.borderLeftWidth) + px(css.paddingLeft),
              right: r.right - px(css.borderRightWidth) - px(css.paddingRight),
              top: r.top,
              bottom: r.bottom,
            }
          })
          const button = await toggle.evaluate((el) => el.getBoundingClientRect().toJSON() as Rect)
          expect(meets(textArea, button), name).toBe(false)
          expect(button.left, name).toBeGreaterThanOrEqual(textArea.right)
          await toggle.click()
          await expect(toggle).toBeFocused()
        }
      })
    }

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
      // Two browsers and three full app loads. Each load in a new browser context fetches the dev server's ~210 modules
      // again (5 to 7 s each on the test machine), so the steps alone took 28 s of the default 30 s on a phone.
      test.slow()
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
