import { expect, test } from '@playwright/test'

test('the app opens and shows PromptPit', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'PromptPit' })).toBeVisible()
})
