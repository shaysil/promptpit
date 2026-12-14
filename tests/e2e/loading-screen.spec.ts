import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'

// MASCOT.md §5: the app-start loading screen. A slow `/api/auth/get-session` keeps the app on it; for the first 400 ms
// only the empty page shows, then Pit walks above "Loading", and the page replaces it at once.

const WALK = 'svg[data-expression="walk"]'

/**
 * The e2e server is Vite in dev mode: the browser fetches the app's ~210 modules one by one, 4 to 7 s on the test
 * machine before React's first render. MASCOT.md §5 counts the 400 ms from the loading screen, not from the request,
 * so each test first waits for the loading screen (the "Loading" status, empty for its first 400 ms) to start, and only
 * then gives Pit 3 s.
 */
const APP_START = { timeout: 15_000 }

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`app-start loading screen (${lang})`, () => {
    test.use({ lang })

    test('shows Pit walking after 400 ms, then the page', async ({ page }) => {
      let release!: () => void
      const held = new Promise<void>((resolve) => (release = resolve))
      await page.route('**/api/auth/get-session', async (route) => {
        await held
        await route.continue()
      })

      await page.goto('/alerts', { waitUntil: 'commit' })
      const status = page.getByRole('status', { name: t.auth.loading })
      await expect(status).toBeVisible(APP_START)
      await expect(page.locator(WALK)).toBeVisible({ timeout: 3000 })
      await expect(status.getByText(t.auth.loading, { exact: true })).toBeVisible()
      // Pit is never mirrored; the wordmark row sits at the inline start: the left edge in English, the right in Hebrew.
      await expect(page.locator(WALK)).toHaveAttribute('direction', 'ltr')
      const wordmark = status.getByText(t.app.name, { exact: true })
      await expect(wordmark).toBeVisible()
      const width = page.viewportSize()!.width
      // Retried: the router's start-up screen hands over to RequireSession's, so the wordmark can be replaced
      // between the visibility check and this read (boundingBox() is null for a detached element).
      await expect(async () => {
        const box = await wordmark.boundingBox()
        expect(box).not.toBeNull()
        if (lang === 'he') expect(width - (box!.x + box!.width)).toBeLessThan(64)
        else expect(box!.x).toBeLessThan(64)
      }).toPass({ timeout: 5000 })
      // Nothing in the loading screen can take focus.
      await expect(status.locator('a, button, input, [tabindex]')).toHaveCount(0)

      release()
      await expect(page.getByRole('heading', { level: 1, name: t.alerts.title })).toBeVisible()
      await expect(page.locator(WALK)).toHaveCount(0)
    })

    test('no Pit when the session answers at once', async ({ page }) => {
      await page.goto('/alerts')
      await expect(page.getByRole('heading', { level: 1, name: t.alerts.title })).toBeVisible()
      await expect(page.locator(WALK)).toHaveCount(0)
    })

    test('on /onboarding the loading screen stands alone, then the app moves on', async ({ page }) => {
      let release!: () => void
      const held = new Promise<void>((resolve) => (release = resolve))
      await page.route('**/api/auth/get-session', async (route) => {
        await held
        await route.continue()
      })
      await page.goto('/onboarding', { waitUntil: 'commit' })
      await expect(page.getByRole('status', { name: t.auth.loading })).toBeVisible(APP_START)
      await expect(page.locator(WALK)).toBeVisible({ timeout: 3000 })
      // No card around it and a single wordmark.
      await expect(page.locator('main')).toHaveCount(0)
      await expect(page.getByText(t.app.name, { exact: true })).toHaveCount(1)
      release()
      // An onboarded member goes on to the feed.
      await expect(page.getByRole('heading', { level: 1, name: t.feed.title })).toBeVisible()
      await expect(page.locator(WALK)).toHaveCount(0)
    })

    test('stands still with reduced motion', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.route('**/api/auth/get-session', () => new Promise(() => {}))
      await page.goto('/alerts', { waitUntil: 'commit' })
      await expect(page.getByRole('status', { name: t.auth.loading })).toBeVisible(APP_START)
      const foot = page.locator(`${WALK} .pit-walk-foot`).first()
      await expect(foot).toBeVisible({ timeout: 3000 })
      await expect(foot).toHaveCSS('animation-name', 'none')
    })

    test.describe('signed out', () => {
      test.use({ account: 'none' })

      test('the loading screen, then the sign-in page, where Pit keeps walking', async ({ page }) => {
        let release!: () => void
        const held = new Promise<void>((resolve) => (release = resolve))
        await page.route('**/api/auth/get-session', async (route) => {
          await held
          await route.continue()
        })
        await page.goto('/people', { waitUntil: 'commit' })
        await expect(page.getByRole('status', { name: t.auth.loading })).toBeVisible(APP_START)
        await expect(page.locator(WALK)).toBeVisible({ timeout: 3000 })
        release()
        await expect(page).toHaveURL(/\/welcome/)
        await expect(page.getByRole('heading', { level: 1, name: t.auth.welcome.title })).toBeVisible()
        await expect(page.getByRole('status', { name: t.auth.loading })).toHaveCount(0)
        // Pit walks on the sign-in pages too (owner decision 2026-12-11): the one shown at this width.
        await expect(page.locator(WALK).filter({ visible: true })).toHaveCount(1)
      })
    })
  })
}
