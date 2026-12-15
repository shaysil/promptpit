// Shared by the image specs (composer-images, images, mentions, avatar): the fixture files, the dev-bucket gate, the post
// clean-up and the composer entry. Not a spec: Playwright runs only `*.spec.ts`.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Locator, Page, TestInfo } from '@playwright/test'
import en from '../../src/i18n/en.json' with { type: 'json' }
import { expect } from './fixtures.ts'

export type Strings = typeof en

const here = path.dirname(fileURLToPath(import.meta.url))
/** The path of a file in `tests/e2e/fixtures/images/` (README.md there says what each one is). */
export const fixture = (name: string) => path.join(here, 'fixtures', 'images', name)

// The upload goes to the `-dev` bucket, which exists only after the owner runs `npm run aws:setup -- --dev --apply`. Until then
// `npm run verify` must not fail on the specs that upload: set PP_E2E_S3=1 once the bucket and its Lambda are set up.
export const bucketReady = process.env.PP_E2E_S3 === '1'
export const needsBucket = 'needs the dev S3 bucket (npm run aws:setup -- --dev); set PP_E2E_S3=1 when it is set up'

/** Whether the page can scroll sideways (it must never, at 390 px or any other width). */
export const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

/** Every image the locator matches has loaded: `toBeVisible()` also passes on a broken image, which keeps its width and height. */
export async function expectLoaded(images: Locator) {
  await expect(images.first()).toBeAttached()
  for (let index = 0; index < (await images.count()); index++) {
    await expect
      .poll(() => images.nth(index).evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0), {
        message: `image ${index} loads`,
        timeout: 20_000,
      })
      .toBe(true)
  }
}

/** Records the id of every post the page creates, and deletes them when the test is over. */
export function trackPosts(page: Page) {
  const ids: string[] = []
  page.on('response', async (response) => {
    if (response.request().method() !== 'POST' || new URL(response.url()).pathname !== '/api/data/posts' || !response.ok()) return
    ids.push(((await response.json()) as { data: { id: string } }).data.id)
  })
  const cleanup = async () => {
    for (const id of ids) await page.evaluate((postId) => fetch(`/api/data/posts/${postId}`, { method: 'DELETE' }), id)
  }
  return { cleanup }
}

/** Opens the composer on Image: `/compose?type=image` on phones, the dialog with the type chosen elsewhere. */
export async function openImageComposer(page: Page, testInfo: TestInfo, t: Strings) {
  if (testInfo.project.name === 'phone') {
    await page.goto('/compose?type=image')
    return page.locator('main')
  }
  await page.goto('/?view=compose&type=image')
  const dialog = page.getByRole('dialog', { name: t.composer.title })
  await expect(dialog).toBeVisible()
  return dialog
}
