// The demo tools (PLAN M2.12, SPEC §6.11) on the e2e server, which runs locally against a local database, so the tools
// are on. Desktop, English. Act as changes only this browser context's cookie: the shared member's saved session stays.
import type { Page } from '@playwright/test'
import { ACCOUNTS } from './env.ts'
import { expect, test } from './fixtures.ts'

test.describe('demo tools (en)', () => {
  test.use({ lang: 'en' })
  test.skip(({ isMobile }) => isMobile, 'desktop only')

  const card = (page: Page) => page.locator('section#demo')
  const headerInitials = (page: Page) => page.getByRole('banner').locator('[data-slot="avatar"]')
  const actAs = async (page: Page, name: string) => {
    await card(page).getByRole('combobox', { name: 'Person' }).selectOption({ label: name })
    await card(page).getByRole('button', { name: 'Act as' }).click()
  }
  const whoAmI = async (page: Page) => ((await (await page.request.get('/api/data/me')).json()) as { data: { user: { handle: string } } }).data.user.handle

  test('Act as Omar: the header shows Omar; Act as back to the e2e member', async ({ page }) => {
    await page.goto('/settings#demo')
    await expect(card(page).getByRole('heading', { level: 2, name: 'Demo tools' })).toBeVisible()
    await expect(headerInitials(page)).toHaveText('EM')

    await actAs(page, 'Omar Haddad')
    await expect(headerInitials(page)).toHaveText('OH')
    expect(await whoAmI(page)).toBe('omar-haddad')
    // The panel stays for the new person, still on the local server.
    await expect(card(page)).toBeVisible()

    await actAs(page, ACCOUNTS.member.name)
    await expect(headerInitials(page)).toHaveText('EM')
    expect(await whoAmI(page)).toBe(ACCOUNTS.member.handle)
  })
})
