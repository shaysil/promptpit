// Accessibility (SPEC §10.1): axe (WCAG 2.2 AA rules, contrast included) finds no serious or critical violation on the
// main screens, each in English and Hebrew, light and dark, on the phone and the desktop project; on the phone, the nav
// items and the post actions are at least 44 x 44 px. Real providers and the network are not involved. The screens only
// read, except onboarding, which uses an account made for the run.
import AxeBuilder from '@axe-core/playwright'
import type { Page, TestInfo } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { E2E_ENV, PASSWORD } from './env.ts'
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

type Strings = typeof en

/** The seeded link post about vitejs/vite: its page has the code viewer button (github.spec.ts). */
const POST = 'p-19'
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** The screen really is in the language and theme of the run, so the audit does not read the wrong one. */
async function audit(page: Page, screen: string, lang: 'en' | 'he', theme: 'light' | 'dark') {
  const html = page.locator('html')
  await expect(html).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
  await expect(html).toHaveAttribute('lang', lang)
  if (theme === 'dark') await expect(html).toHaveClass(/(^|\s)dark(\s|$)/)
  else await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/)
  // Let motion and loading states settle: a half-faded element has a blended colour.
  await page.waitForLoadState('networkidle')
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  const serious = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.map((n) => `${n.target.join(' ')}: ${n.failureSummary?.split('\n')[1] ?? ''}`) }))
  expect(serious, `${screen}: serious or critical axe violations`).toEqual([])
}

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })

/** A screen: how to reach it, and what shows when it is there. */
interface Screen {
  name: string
  open(page: Page, t: Strings, testInfo: TestInfo): Promise<void>
}

const SIGNED_IN: Screen[] = [
  {
    name: 'feed',
    async open(page, t) {
      await page.goto('/')
      await expect(heading(page, t.feed.title)).toBeAttached()
      await expect(page.locator('[data-slot="post-card"]').first()).toBeVisible()
    },
  },
  {
    name: 'post detail',
    async open(page) {
      await page.goto(`/p/${POST}`)
      await expect(page.locator('[data-slot="post-card"]')).toBeVisible()
    },
  },
  {
    name: 'people',
    async open(page, t) {
      await page.goto('/people')
      await expect(heading(page, t.people.title)).toBeVisible()
    },
  },
  {
    name: 'profile',
    async open(page) {
      await page.goto('/u/priya-n')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    },
  },
  {
    name: 'alerts',
    async open(page, t) {
      await page.goto('/alerts')
      await expect(heading(page, t.alerts.title)).toBeVisible()
    },
  },
  {
    name: 'settings',
    async open(page, t) {
      await page.goto('/settings')
      await expect(heading(page, t.settings.title)).toBeVisible()
    },
  },
  {
    name: 'composer',
    async open(page, t, testInfo) {
      await page.goto('/')
      if (testInfo.project.name === 'phone') {
        await page.getByRole('navigation').getByRole('link', { name: t.nav.post, exact: true }).click()
        await expect(page).toHaveURL(/\/compose$/)
        await expect(page.locator('main')).toBeVisible()
      } else {
        await page.getByRole('banner').getByRole('button', { name: t.nav.post }).click()
        await expect(page.getByRole('dialog', { name: t.composer.title })).toBeVisible()
      }
    },
  },
  {
    name: 'code viewer',
    async open(page, t) {
      await page.goto(`/p/${POST}`)
      await page.locator('[data-slot="post-card"]').getByRole('button', { name: t.repo.viewCode }).click()
      const viewer = page.locator('[data-slot="code-viewer"]')
      await expect(viewer).toBeVisible()
      await expect(viewer.locator('[data-slot="readme"]')).toBeVisible()
    },
  },
]

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`axe, signed in (${lang}, ${theme})`, () => {
      test.use({ lang, theme })
      test.beforeEach(async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme })
      })

      for (const screen of SIGNED_IN) {
        test(screen.name, async ({ page }, testInfo) => {
          await screen.open(page, t, testInfo)
          await audit(page, `${screen.name} (${lang}, ${theme}, ${testInfo.project.name})`, lang, theme)
        })
      }
    })

    test.describe(`axe, signed out (${lang}, ${theme})`, () => {
      test.use({ lang, theme, account: 'none' })
      test.beforeEach(async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme })
      })

      test('welcome', async ({ page }, testInfo) => {
        await page.goto('/welcome')
        await expect(heading(page, t.auth.welcome.title)).toBeVisible()
        await audit(page, `welcome (${lang}, ${theme}, ${testInfo.project.name})`, lang, theme)
      })

      test('create account', async ({ page }, testInfo) => {
        await page.goto('/welcome/create')
        await expect(page.getByLabel(t.auth.create.inviteCode)).toBeVisible()
        await audit(page, `create account (${lang}, ${theme}, ${testInfo.project.name})`, lang, theme)
      })

      test('onboarding', async ({ page, baseURL }, testInfo) => {
        // A new account that has not chosen a handle yet; the cookie lands in this browser.
        const who = `a11y-${lang}-${theme}-${testInfo.project.name}-${testInfo.retry}`
        const signUp = await page.request.post('/api/auth/sign-up/email', {
          headers: { Origin: baseURL! },
          data: { name: `A11y ${who}`, email: `${who}@e2e.test`, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
        })
        expect(signUp.status()).toBe(200)
        await page.goto('/onboarding')
        await expect(heading(page, t.auth.onboarding.title)).toBeVisible()
        await audit(page, `onboarding (${lang}, ${theme}, ${testInfo.project.name})`, lang, theme)
      })
    })
  }
}

test.describe('touch targets on the phone', () => {
  test('the nav items and the post actions are at least 44 x 44 px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'The phone project only')
    await page.goto('/')
    const nav = page.getByRole('navigation')
    await expect(nav.getByRole('link', { name: en.nav.people, exact: true })).toBeVisible()
    await expect(page.locator('[data-slot="action-bar"]').first()).toBeVisible()
    const tiny = (selector: string) =>
      page.locator(selector).evaluateAll((els) =>
        els
          .filter((el) => (el as HTMLElement).offsetParent !== null)
          .map((el) => {
            const box = el.getBoundingClientRect()
            return { name: el.getAttribute('aria-label') ?? el.textContent?.trim(), width: box.width, height: box.height }
          })
          .filter((b) => b.width < 43.5 || b.height < 43.5),
      )
    expect(await tiny('nav a, nav button')).toEqual([])
    expect(await tiny('[data-slot="action-bar"] button, [data-slot="action-bar"] a')).toEqual([])
    // Everything else the feed shows to touch, too.
    expect(await smallTargets(page)).toEqual([])
  })
})
