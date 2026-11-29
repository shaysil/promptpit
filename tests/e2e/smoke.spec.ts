import { expect, test } from './fixtures.ts'

test('the app opens and shows PromptPit', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'PromptPit' }).first()).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible()
})
