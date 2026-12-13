// The composer (SPEC §6.4.1, §6.4.2): the phone screen and the desktop dialog, over the seeded database. Every post a
// test makes is deleted again by its author, so the other specs' feeds are left as they were.
import type { Page, TestInfo } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'

type Strings = typeof en

/** Records the id of every post the page creates, and deletes them when the test is over. */
function trackPosts(page: Page) {
  const ids: string[] = []
  page.on('response', async (response) => {
    if (response.request().method() !== 'POST' || new URL(response.url()).pathname !== '/api/data/posts' || !response.ok()) return
    ids.push(((await response.json()) as { data: { id: string } }).data.id)
  })
  const cleanup = async () => {
    for (const id of ids) {
      await page.evaluate((postId) => fetch(`/api/data/posts/${postId}`, { method: 'DELETE' }), id)
    }
  }
  return { ids, cleanup }
}

/** The Post tab on phones, the Post item of the top bar elsewhere. Returns where the form is. */
async function openComposer(page: Page, testInfo: TestInfo, t: Strings) {
  await page.goto('/')
  if (testInfo.project.name === 'phone') {
    await page.getByRole('navigation').getByRole('link', { name: t.nav.post, exact: true }).click()
    await expect(page).toHaveURL(/\/compose$/)
    return page.locator('main')
  }
  await page.getByRole('banner').getByRole('button', { name: t.nav.post }).click()
  const dialog = page.getByRole('dialog', { name: t.composer.title })
  await expect(dialog).toBeVisible()
  return dialog
}

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`composer (${lang})`, () => {
    test.use({ lang })
    let created: ReturnType<typeof trackPosts>

    test.beforeEach(async ({ page }) => {
      created = trackPosts(page)
    })
    test.afterEach(async () => {
      await created.cleanup()
    })

    async function post(page: Page, form: ReturnType<Page['locator']>, caption: string) {
      await form.getByRole('button', { name: t.composer.post, exact: true }).click()
      await expect(page.getByText(t.composer.posted, { exact: true })).toBeVisible()
      await expect(page).toHaveURL(/\/$/)
      const first = page.locator('main [data-slot="post-card"]').first()
      await expect(first).toContainText(caption)
      await page.reload()
      await expect(page.locator('main [data-slot="post-card"]').first()).toContainText(caption)
    }

    test('creates a text post that shows first in the feed and survives a reload', async ({ page }, testInfo) => {
      const form = await openComposer(page, testInfo, t)
      const caption = `e2e text ${lang} ${Date.now()}`
      await form.getByRole('combobox', { name: t.composer.caption.text }).fill(caption)
      await post(page, form, caption)
    })

    test('creates a YouTube video post', async ({ page }, testInfo) => {
      const form = await openComposer(page, testInfo, t)
      const caption = `e2e video ${lang} ${Date.now()}`
      await form.getByRole('button', { name: t.composer.type.video, exact: true }).click()
      await form.getByRole('combobox', { name: t.composer.caption.optional }).fill(caption)
      const link = form.getByRole('textbox', { name: t.composer.video.label })
      await link.fill('https://example.com/v.mp4')
      await expect(form.getByText(t.composer.error.video)).toBeVisible()
      await expect(form.getByRole('button', { name: t.composer.post, exact: true })).toBeDisabled()
      await link.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
      await expect(form.locator('[data-slot="video"]')).toBeVisible()
      await post(page, form, caption)
    })

    test('creates a link post', async ({ page }, testInfo) => {
      const form = await openComposer(page, testInfo, t)
      const caption = `e2e link ${lang} ${Date.now()}`
      await form.getByRole('button', { name: t.composer.type.link, exact: true }).click()
      await form.getByRole('combobox', { name: t.composer.caption.optional }).fill(caption)
      await form.getByRole('textbox', { name: t.composer.link.label }).fill('https://example.com/some/page')
      await post(page, form, caption)
    })

    test('creates a prompt post with a model, an output and a repository, and shows it whole on its page', async ({ page }, testInfo) => {
      const form = await openComposer(page, testInfo, t)
      const caption = `e2e prompt ${lang} ${Date.now()}`
      await form.getByRole('button', { name: t.composer.type.prompt, exact: true }).click()
      await form.getByRole('combobox', { name: t.composer.caption.optional }).fill(caption)
      await form.getByRole('textbox', { name: t.composer.prompt.label }).fill('Refactor this function.\nKeep the tests green.')
      await form.getByRole('combobox', { name: t.composer.prompt.model }).fill('Claude Sonnet 5.5')
      await form.getByRole('textbox', { name: t.composer.prompt.output }).fill('## Result\n\nDone.')
      // Detection (SPEC §6.4.2) answers from the mocks' fixtures: a Pages repo shows its live card and no author field...
      const repoField = form.getByRole('textbox', { name: t.composer.repo.label })
      await repoField.fill('https://github.com/mdn/dom-examples')
      const detected = form.locator('[data-slot="repo-detected"]')
      await expect(detected.getByRole('button', { name: t.repo.openLive })).toBeVisible()
      await expect(form.getByText(t.composer.repo.noLive)).toHaveCount(0)
      // ...a repo with no live site offers it.
      await repoField.fill('https://github.com/octocat/Hello-World/tree/master')
      await expect(detected.getByRole('group', { name: 'octocat/Hello-World' })).toBeVisible()
      await expect(form.getByText(t.composer.repo.noLive)).toBeVisible()
      await form.getByRole('button', { name: t.composer.post, exact: true }).click()
      await expect(page.getByText(t.composer.posted, { exact: true })).toBeVisible()
      await expect.poll(() => created.ids.length).toBe(1)
      await page.goto(`/p/${created.ids[0]}`)
      const card = page.locator('[data-slot="post-card"]')
      await expect(card.locator('[data-slot="prompt-block"]')).toContainText('Refactor this function.')
      await expect(card.locator('[data-slot="prompt-block"]')).toContainText('Claude Sonnet 5.5')
      await expect(card.locator('[data-slot="output-block"]').getByRole('heading', { name: 'Result' })).toBeVisible()
      await expect(card.locator('[data-slot="repo-attachment"]')).toContainText('octocat/Hello-World')
      await expect(card.locator('[data-slot="repo-attachment"]')).toContainText('My first repository on GitHub!')
    })

    test('keeps a draft across closing the composer, and Discard removes it', async ({ page }, testInfo) => {
      const form = await openComposer(page, testInfo, t)
      const caption = `e2e draft ${lang}`
      await form.getByRole('combobox', { name: t.composer.caption.text }).fill(caption)
      await expect(form.getByText(t.composer.draft.saved)).toBeVisible()
      await page.reload()
      // The phone page reloads in place; the dialog is part of the URL too.
      const again = testInfo.project.name === 'phone' ? page.locator('main') : page.getByRole('dialog')
      await expect(again.getByRole('combobox', { name: t.composer.caption.text })).toHaveValue(caption)
      await again.getByRole('button', { name: t.composer.draft.discard }).click()
      await page.getByRole('dialog').getByRole('button', { name: t.composer.draft.discardConfirm }).click()
      await expect(page).toHaveURL(/\/$/)
      const reopened = await openComposer(page, testInfo, t)
      await expect(reopened.getByRole('combobox', { name: t.composer.caption.text })).toHaveValue('')
    })
  })
}

test.describe('where the composer lives', () => {
  test('phone: /compose is a full screen whose Close goes back', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'the full screen is the phone layout')
    await page.goto('/people')
    await page.getByRole('navigation').getByRole('link', { name: en.nav.post, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: en.composer.title })).toBeVisible()
    await page.getByRole('button', { name: en.common.close }).click()
    await expect(page).toHaveURL(/\/people$/)
  })

  test('desktop: /compose opens the dialog over the feed, and focus returns to Post', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the dialog is the wide layout')
    await page.goto('/compose')
    await expect(page).toHaveURL(/\/\?view=compose$/)
    const dialog = page.getByRole('dialog', { name: en.composer.title })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('combobox', { name: en.composer.caption.text })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/$/)
    // Opened from the button, the dialog starts in the caption and gives focus back to the button.
    const button = page.getByRole('banner').getByRole('button', { name: en.nav.post })
    await button.click()
    await expect(dialog.getByRole('combobox', { name: en.composer.caption.text })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(button).toBeFocused()
  })
})

// SPEC §8.7, PLAN M6.5: the e2e server answers GitHub from the recorded fixtures (PP_GITHUB_FIXTURES), with no network.
test('the GitHub routes answer from the server fixtures, and the repo refresh runs end to end', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const status = async (path: string) => (await fetch(path)).status
    const pages = (await (await fetch('/api/data/github/repo?owner=mdn&repo=dom-examples')).json()) as { data: { live: unknown } }
    return {
      worker: navigator.serviceWorker?.controller?.scriptURL ?? null,
      pages: pages.data.live,
      rateLimited: await status('/api/data/github/repo?owner=fixture&repo=rate-limited'),
      missing: await status('/api/data/github/repo?owner=fixture&repo=missing'),
      emptyTree: ((await (await fetch('/api/data/github/tree?owner=fixture&repo=empty&ref=main')).json()) as { data: { entries: unknown[] } }).data.entries,
    }
  })
  expect(result).toEqual({
    worker: null,
    pages: { url: 'https://mdn.github.io/dom-examples/', source: 'pages' },
    rateLimited: 429,
    missing: 404,
    emptyTree: [],
  })
})
