// The market (MK.13, MK.17): the page (the address is the state, the chips scroll inside their own row, the page never scrolls
// sideways), then the flows of the code market in English and Hebrew on phone and desktop: a listing found by its Hebrew tag
// and by a search with niqqud, saved and rated by another member (who is two people with their own browsers, `people` in
// fixtures.ts), the alerts the author gets, Use this template, removing a listing, and the seven-item navigation in Hebrew.
import type { Page } from '@playwright/test'
import { isolate } from './chat-helpers.ts'
import { expect, test } from './fixtures.ts'
import { LANGS, WORD, WORD_POINTED, card, listCodePost } from './market-helpers.ts'

const noSidewaysScroll = (page: Page) => page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)

for (const [lang, s] of [
  ['en', { title: 'Market', all: 'All', saved: 'Saved', search: 'Search the market' }],
  ['he', { title: 'שוק', all: 'הכול', saved: 'שמורים', search: 'חיפוש בשוק' }],
] as const) {
  test.describe(`the market page in ${lang}`, () => {
    test.use({ lang })

    test('has no sideways scroll, scrolls the chips in their row, and keeps the tab and search in the address', async ({ page }, testInfo) => {
      await page.goto('/market')
      await expect(page.getByRole('heading', { level: 1, name: s.title })).toBeVisible()
      const all = page.getByRole('button', { name: s.all, exact: true })
      await expect(all).toBeVisible()
      expect(await noSidewaysScroll(page)).toBe(true)
      if (testInfo.project.name === 'phone') {
        // Nine chips do not fit 390 px: the row scrolls, the page does not.
        expect(await all.locator('..').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
      }
      await page.getByRole('tab', { name: s.saved }).click()
      await expect(page).toHaveURL(/\/market\?tab=saved$/)
      await page.getByRole('searchbox', { name: s.search }).fill('react')
      await expect(page).toHaveURL(/\/market\?q=react&tab=saved$/)
      expect(await noSidewaysScroll(page)).toBe(true)
    })
  })
}

for (const [lang, t] of LANGS) {
  test.describe(`the code market (${lang})`, () => {
    test.use({ lang })

    test('a listing is found by its Hebrew tag and by a search with niqqud; another member saves it and rates it 4 with a review, and the author is alerted', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('mk-mkt', 2)
      const { id, title, tag } = await listCodePost(ann!)

      // Found by the Hebrew tag: the tag link of a card opens the market on that tag.
      await bo!.page.goto(`/market?q=${encodeURIComponent(`${WORD} ${ann!.handle}`)}`)
      const found = card(bo!.page, title)
      await expect(found).toBeVisible()
      await found.getByRole('link', { name: t.market.panel.tag.replace('{{tag}}', tag) }).click()
      await expect(bo!.page).toHaveURL((url) => url.pathname === '/market' && url.searchParams.get('tag') === tag)
      await expect(card(bo!.page, title)).toBeVisible()

      // Found by a search typed with niqqud (the title is stored without it).
      await bo!.page.goto('/market')
      await bo!.page.getByRole('searchbox', { name: t.market.page.searchLabel }).fill(`${WORD_POINTED} ${ann!.handle}`)
      await expect(card(bo!.page, title)).toBeVisible()

      // Save from the card: pressed, and under Saved.
      const save = card(bo!.page, title).getByRole('button', { name: t.market.page.save.replace('{{title}}', isolate(title)) })
      await save.click()
      await expect(save).toHaveAttribute('aria-pressed', 'true')
      await bo!.page.goto('/market?tab=saved')
      await expect(card(bo!.page, title)).toBeVisible()

      // Rate 4 with a review on the Reviews tab of the post page.
      await bo!.page.goto(`/p/${id}`)
      await bo!.page.getByRole('tab', { name: t.market.tabs.reviews }).click()
      const form = bo!.page.getByRole('form', { name: t.market.reviews.yourRating })
      await form.getByRole('radio', { name: t.market.reviews.star_other.replace('{{count}}', '4'), exact: true }).click()
      await expect(form.getByRole('radio', { name: t.market.reviews.star_other.replace('{{count}}', '4'), exact: true })).toBeChecked()
      await form.getByRole('textbox', { name: t.market.reviews.reviewLabel }).fill('Clear and short, I use it every day.')
      await form.getByRole('button', { name: t.market.reviews.saveReview }).click()
      await expect(bo!.page.getByText('Clear and short, I use it every day.').last()).toBeVisible()
      await expect(form.getByRole('button', { name: t.market.reviews.saveReview })).toBeDisabled()
      const panel = bo!.page.locator('[data-slot="market-panel"]')
      await expect(panel.getByText(t.market.rating.count_one.replace('{{count}}', '1'))).toBeVisible()
      await expect(panel.getByText(t.market.panel.saves_one.replace('{{count}}', '1'))).toBeVisible()

      // Ann (the author, in her own browser) is alerted to both.
      await ann!.page.goto('/alerts')
      await expect(ann!.page.getByRole('link', { name: t.alerts.listingSaved.single.replace('{{a}}', isolate(bo!.name)) })).toBeVisible()
      const rated = ann!.page.getByRole('link', { name: t.alerts.listingReviewed.replace('{{a}}', isolate(bo!.name)) })
      await expect(rated).toBeVisible()
      // The stars sit beside the sentence and describe its link.
      const stars = t.alerts.stars_other.replace('{{count}}', '4')
      await expect(ann!.page.getByRole('img', { name: stars })).toBeVisible()
      await expect(rated).toHaveAccessibleDescription(stars)
      // Her own listing shows the rating and the save too, and she cannot rate it.
      await ann!.page.goto(`/p/${id}`)
      await expect(ann!.page.locator('[data-slot="market-panel"]').getByText(t.market.rating.count_one.replace('{{count}}', '1'))).toBeVisible()
      await ann!.page.getByRole('tab', { name: t.market.tabs.reviews }).click()
      await expect(ann!.page.getByRole('form', { name: t.market.reviews.yourRating })).toHaveCount(0)
    })

    test('Use this template opens GitHub\'s generate page for the repository and adds one used', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('mk-tpl', 2)
      const url = 'https://github.com/actions/typescript-action'
      const title = `Action template ${ann!.handle}`
      const created = await ann!.api.post('/api/data/posts', {
        data: {
          type: 'link',
          caption: 'A starting point for a TypeScript action',
          url,
          repo: { owner: 'actions', name: 'typescript-action', url },
          listing: { title, category: 'templates', tags: ['typescript'] },
        },
      })
      expect(created.ok(), await created.text()).toBe(true)
      const id: string = (await created.json()).data.id

      // The popup goes to GitHub: answer it here, the test reads only its address.
      await bo!.context.route('https://github.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>GitHub</title>' }))
      await bo!.page.goto(`/p/${id}`)
      const panel = bo!.page.locator('[data-slot="market-panel"]')
      const use = panel.getByRole('link', { name: t.repo.useTemplate, exact: true })
      await expect(use).toBeVisible({ timeout: 15_000 }) // the panel is a lazy chunk, and a project's button waits for its listing
      await expect(use).toHaveAttribute('href', `${url}/generate`)
      const used = bo!.page.waitForResponse((r) => r.url().endsWith(`/api/data/listings/${id}/use`) && r.request().method() === 'POST')
      const [popup] = await Promise.all([bo!.page.waitForEvent('popup'), use.click()])
      expect(popup.url()).toBe(`${url}/generate`)
      expect((await used).ok()).toBe(true)
      await popup.close()
      await expect(panel.getByText(t.market.panel.used_one.replace('{{count}}', '1'))).toBeVisible()
    })

    test('Remove from the market hides the listing from All and keeps it under My listings, with its post', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('mk-rm', 2)
      const { id, title } = await listCodePost(ann!)
      await bo!.page.goto(`/market?q=${encodeURIComponent(title)}`)
      await expect(card(bo!.page, title)).toBeVisible()

      // Ann removes it from the menu of her post, and confirms.
      await ann!.page.goto(`/p/${id}`)
      await ann!.page.locator('[data-slot="post-card"]').getByRole('button', { name: t.post.more }).first().click()
      await ann!.page.getByRole('menuitem', { name: t.post.unlist }).click()
      await ann!.page.getByRole('button', { name: t.post.unlist, exact: true }).click()
      await expect(ann!.page.getByText(t.post.unlisted, { exact: true })).toBeVisible()

      // Gone from All for everyone else. The search also shows near matches (fuzzy titles), so the page is not "no results":
      // the answer of the market route is what proves the listing is out, and the page shows no card for it.
      const answer = await bo!.api.get(`/api/data/market?q=${encodeURIComponent(title)}`)
      expect(answer.ok()).toBe(true)
      expect(((await answer.json()).data.items as { postId: string }[]).some((c) => c.postId === id)).toBe(false)
      await bo!.page.goto(`/market?q=${encodeURIComponent(title)}`)
      await expect(bo!.page.getByRole('searchbox', { name: t.market.page.searchLabel })).toHaveValue(title)
      await expect(card(bo!.page, title)).toHaveCount(0)

      // Still under My listings, marked as not in the market; the post is still there.
      await ann!.page.goto('/market?tab=mine')
      const mine = card(ann!.page, title)
      await expect(mine).toBeVisible()
      await expect(mine.getByText(t.market.notInMarket, { exact: true })).toBeVisible()
      await ann!.page.goto(`/p/${id}`)
      await expect(ann!.page.locator('[data-slot="code-block"]')).toBeVisible()
    })

    test('the seven navigation items fit the screen and the page does not scroll sideways', async ({ page }) => {
      await page.goto('/market')
      await expect(page.getByRole('heading', { level: 1, name: t.market.title })).toBeVisible()
      const nav = page.getByRole('navigation', { name: t.app.mainNavigation })
      const items = nav.locator('a, button')
      await expect(items).toHaveCount(7)
      const width = page.viewportSize()!.width
      for (const item of await items.all()) {
        const box = (await item.boundingBox())!
        // Inside the screen on both sides (a right-to-left page hides what spills past its left edge).
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(width)
        // The label is whole: not wrapped, not cut off.
        const label = item.locator('[data-slot="nav-label"]')
        expect((await label.boundingBox())!.height).toBeLessThan(20)
        expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      }
      await expect(nav.getByRole('link', { name: t.nav.market, exact: true })).toHaveAttribute('aria-current', 'page')
      expect(await noSidewaysScroll(page)).toBe(true)
    })
  })
}
