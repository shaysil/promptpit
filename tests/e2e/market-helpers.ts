// What the code market specs share (MK.17): the strings with the market bundle, a Code post with a listing made through the API,
// and the composer opened the way the project does (a page on the phone, a dialog on the desktop).
import type { Locator, Page, TestInfo } from '@playwright/test'
import { STRINGS } from './a11y-screens.ts'
import { expect, type Person } from './fixtures.ts'

export const LANGS = [
  ['en', STRINGS.en],
  ['he', STRINGS.he],
] as const
export type Strings = (typeof STRINGS)['en']

/** The Hebrew word the tests list and search: "debounce". The same word with its niqqud (vowel points). */
export const WORD = 'דיבאונס'
export const WORD_POINTED = 'דִּיבַּאוּנְס'

/** Digits that differ on every call, so a Hebrew tag (letters, digits and hyphens only) is the test's own. */
export const digits = () => String(Date.now()).slice(-9)

/** Code with an indented line, a Hebrew comment and a trailing newline: copied as it was stored. */
export const CODE = 'export function debounce(fn, ms) {\n  // השהיה לפני קריאה\n  let timer\n  return (...args) => {\n    clearTimeout(timer)\n    timer = setTimeout(() => fn(...args), ms)\n  }\n}\n'

export interface Made {
  id: string
  title: string
  tag: string
}

/** A Code post with its listing, made by `author` through the API (the composer has its own test). */
export async function listCodePost(author: Person, over: { title?: string; tag?: string } = {}): Promise<Made> {
  const title = over.title ?? `${WORD} ${author.handle}`
  const tag = over.tag ?? `${WORD}-${digits()}`
  const created = await author.api.post('/api/data/posts', {
    data: { type: 'code', caption: '', code: CODE, language: 'javascript', listing: { title, category: 'code_snippets', tags: [tag], notes: 'Use it in a search box.' } },
  })
  expect(created.ok(), await created.text()).toBe(true)
  return { id: (await created.json()).data.id, title, tag }
}

/** The composer: the full screen on the phone, the dialog from the top bar on the desktop. */
export async function openComposer(page: Page, testInfo: TestInfo, t: Strings): Promise<Locator> {
  await page.goto('/')
  // The app is ready (a click before it is does nothing).
  await expect(page.getByRole('heading', { level: 1, name: t.nav.feed })).toBeVisible({ timeout: 15_000 })
  if (testInfo.project.name === 'phone') {
    await page.getByRole('navigation').getByRole('link', { name: t.nav.post, exact: true }).click()
    await expect(page).toHaveURL(/\/compose$/)
    return page.locator('main')
  }
  await page.getByRole('banner').getByRole('button', { name: t.nav.post }).click()
  return page.getByRole('dialog', { name: t.composer.title })
}

/** The listing cards of the market page that carry this title. */
export const card = (page: Page, title: string) => page.locator('[data-slot="listing-card"]').filter({ hasText: title })
