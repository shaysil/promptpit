// Sign out after 1 hour without activity (PLAN AU.1, SPEC §6.1 "Sessions"; code: shared/rules/session.ts,
// src/data/idle.ts, src/data/http/session.ts, src/features/auth-ui). The browser's clock is faked (`page.clock`), so
// an hour passes at once; the server's clock is real. "The server session is gone" is proved with the person's own API
// client, which holds the same session token as the browser did: after the app's sign-out request it answers 401.
// Each test makes its own person (`people` in fixtures.ts), because signing out ends that person's session.
import type { Page } from '@playwright/test'
import { LANGS } from './chat-helpers.ts'
import { PASSWORD } from './env.ts'
import { expect, test, type Person } from './fixtures.ts'

const MIN = 60_000
const feedHeading = (page: Page, title: string) => page.getByRole('heading', { level: 1, name: title })
/** A key press is activity (`keydown`) and does nothing else. */
const activity = (page: Page) => page.keyboard.press('Shift')
const sessionAlive = async (person: Person) => (await person.api.get('/api/data/me')).status()

for (const [lang, t] of LANGS) {
  test.describe(`idle sign-out (${lang})`, () => {
    test.use({ lang })

    test('activity every 50 minutes for 3 hours keeps the person signed in', async ({ people }) => {
      test.slow()
      const [ann] = await people('idle-active', 1)
      await ann.page.clock.install()
      await ann.page.goto('/')
      await expect(feedHeading(ann.page, t.feed.title)).toBeVisible()
      for (let round = 0; round < 4; round += 1) {
        await ann.page.clock.runFor(50 * MIN)
        await activity(ann.page)
        await expect(feedHeading(ann.page, t.feed.title)).toBeVisible()
      }
      await expect(ann.page).not.toHaveURL(/\/welcome/)
      expect(await sessionAlive(ann)).toBe(200)
    })

    test('61 minutes without activity lands on /welcome with the notice and ends the session on the server', async ({ people }) => {
      const [ann] = await people('idle-out', 1)
      await ann.page.clock.install()
      await ann.page.goto('/')
      await expect(feedHeading(ann.page, t.feed.title)).toBeVisible()
      expect(await sessionAlive(ann)).toBe(200)

      await ann.page.clock.fastForward(61 * MIN)
      await expect(ann.page).toHaveURL(/\/welcome$/)
      await expect(ann.page.getByRole('status').filter({ hasText: t.auth.idleSignedOut })).toBeVisible()
      await expect(feedHeading(ann.page, t.feed.title)).toHaveCount(0)
      // The sign-out request reached the server: the same session token no longer works.
      await expect.poll(() => sessionAlive(ann)).toBe(401)
    })

    test('two tabs of one session: activity in one keeps the other signed in; when idle both end on /welcome', async ({ people }) => {
      test.slow()
      const [ann] = await people('idle-tabs', 1)
      const tabA = ann.page
      await ann.context.clock.install()
      await tabA.goto('/')
      const tabB = await ann.context.newPage()
      await tabB.goto('/')
      await expect(feedHeading(tabA, t.feed.title)).toBeVisible()
      await expect(feedHeading(tabB, t.feed.title)).toBeVisible()
      // The two pages' fake clocks started at their own install, a few seconds apart; one device has one clock.
      await ann.context.clock.setSystemTime(new Date())
      await activity(tabA)

      // 50 min, activity in A only; 50 min more is 100 min since the start but 50 since A's activity.
      await ann.context.clock.runFor(50 * MIN)
      await activity(tabA)
      await ann.context.clock.runFor(50 * MIN)
      await expect(feedHeading(tabB, t.feed.title)).toBeVisible()
      await expect(feedHeading(tabA, t.feed.title)).toBeVisible()
      expect(await sessionAlive(ann)).toBe(200)

      // No one touches either tab for 61 min.
      await ann.context.clock.fastForward(61 * MIN)
      await expect(tabA).toHaveURL(/\/welcome$/)
      await expect(tabB).toHaveURL(/\/welcome$/)
      await expect(tabB.getByRole('status').filter({ hasText: t.auth.idleSignedOut })).toBeVisible()
      await expect.poll(() => sessionAlive(ann)).toBe(401)
    })

    test('an app reopened after more than an hour lands on /welcome and never shows the feed', async ({ people }) => {
      const [ann] = await people('idle-reopen', 1)
      await ann.page.clock.install()
      await ann.page.goto('/')
      await expect(feedHeading(ann.page, t.feed.title)).toBeVisible()
      await ann.page.close()

      // A new page in the same context (the same localStorage and cookie), 90 minutes later by its clock.
      const later = await ann.context.newPage()
      await later.addInitScript(() => {
        const seen = new Set<string>()
        ;(window as unknown as { seenHeadings: Set<string> }).seenHeadings = seen
        const scan = () => document.querySelectorAll('h1').forEach((h) => seen.add(h.textContent ?? ''))
        new MutationObserver(scan).observe(document, { childList: true, subtree: true, characterData: true })
      })
      await later.clock.install({ time: new Date(Date.now() + 90 * MIN) })
      await later.goto('/')
      await expect(later).toHaveURL(/\/welcome$/)
      await expect(later.getByRole('status').filter({ hasText: t.auth.idleSignedOut })).toBeVisible()
      const headings = await later.evaluate(() => [...(window as unknown as { seenHeadings: Set<string> }).seenHeadings])
      expect(headings, 'headings that were ever on screen').not.toContain(t.feed.title)
      await expect.poll(() => sessionAlive(ann)).toBe(401)
    })

    test('background traffic (socket and polling) is not activity', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('idle-bg', 2)
      const opened = ann.page.waitForEvent('websocket', { predicate: (socket) => socket.url().includes('/api/ws') })
      await ann.page.clock.install()
      await ann.page.goto('/')
      await expect(feedHeading(ann.page, t.feed.title)).toBeVisible()
      await opened

      // A push over the open socket arrives, and the app's timers (heartbeat, polling) run for the whole hour.
      const created = await bo.api.post('/api/data/posts', { data: { type: 'text', caption: `Idle push ${bo.handle}` } })
      expect(created.ok()).toBe(true)
      await expect(ann.page.getByRole('button', { name: t.feed.newPosts_one.replace('{{count}}', '1') })).toBeVisible()
      await ann.page.clock.runFor(61 * MIN)
      await expect(ann.page).toHaveURL(/\/welcome$/)
      await expect(ann.page.getByRole('status').filter({ hasText: t.auth.idleSignedOut })).toBeVisible()
      await expect.poll(() => sessionAlive(ann)).toBe(401)
    })

    test('after an idle sign-out, signing in again works and is not signed out at once; the notice goes after 10 minutes', async ({ people }) => {
      test.slow()
      const [ann] = await people('idle-again', 1)
      await ann.page.clock.install()
      await ann.page.goto('/')
      await expect(feedHeading(ann.page, t.feed.title)).toBeVisible()
      await ann.page.clock.fastForward(61 * MIN)
      await expect(ann.page).toHaveURL(/\/welcome$/)
      const notice = ann.page.getByRole('status').filter({ hasText: t.auth.idleSignedOut })
      await expect(notice).toBeVisible()

      // The page remounts: within 10 minutes the notice is still there, after them it is not.
      const remount = async () => {
        await ann.page.getByRole('link', { name: t.auth.create.link }).click()
        await expect(ann.page).toHaveURL(/\/welcome\/create/)
        // Wait for the Create page itself: a back step while its chunk still loads leaves Welcome mounted.
        await expect(ann.page.getByLabel(t.auth.name)).toBeVisible()
        await ann.page.goBack()
        await expect(ann.page).toHaveURL(/\/welcome$/)
        await expect(ann.page.getByLabel(t.auth.name)).toHaveCount(0)
        await expect(ann.page.getByLabel(t.auth.email)).toBeVisible()
      }
      await ann.page.clock.fastForward(5 * MIN)
      await remount()
      await expect(notice).toBeVisible()
      await ann.page.clock.fastForward(6 * MIN)
      await remount()
      await expect(notice).toHaveCount(0)

      await ann.page.getByLabel(t.auth.email).fill(`${ann.handle}@e2e.test`)
      await ann.page.getByLabel(t.auth.password, { exact: true }).fill(PASSWORD)
      await ann.page.getByRole('button', { name: t.auth.signIn, exact: true }).click()
      await expect(feedHeading(ann.page, t.feed.title)).toBeVisible()
      // Not signed out at once (the old activity time and the owed sign-out are gone), and the new session works.
      await ann.page.clock.fastForward(2 * MIN)
      await activity(ann.page)
      await ann.page.clock.fastForward(30 * MIN)
      await expect(feedHeading(ann.page, t.feed.title)).toBeVisible()
      await expect(ann.page).not.toHaveURL(/\/welcome/)
      const me = await ann.page.request.get('/api/data/me')
      expect(me.status()).toBe(200)
    })
  })
}
