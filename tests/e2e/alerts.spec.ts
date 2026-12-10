// Alerts over the seeded database (SPEC §6.10, §9, NETWORK §7), on the phone (390 px) and the desktop (1280 px)
// projects. A new account per run receives them: its welcome friend request, then likes and a comment from the two
// shared accounts on a post it deletes again. "Simulate activity" of PLAN M8.1 is not used: that tool does not exist yet.
import type { Locator, Page } from '@playwright/test'
import { SEED_USERS } from '../../api/_db/seed/users.ts'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { isolate } from '../../src/lib/bidi.ts'
import { ACCOUNTS, authFile, E2E_ENV, PASSWORD } from './env.ts'
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

const priya = SEED_USERS.find((u) => u.handle === 'priya-n')!.name
const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)
const box = async (locator: Locator) => (await locator.boundingBox())!

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`alerts (${lang})`, () => {
    test.use({ lang, account: 'none' })

    test('a request, grouped likes and a comment; opening, accepting and mark all as read', async ({
      page,
      baseURL,
      playwright,
    }, testInfo) => {
      const phone = testInfo.project.name === 'phone'
      const width = page.viewportSize()!.width
      const who = `${lang}-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}`
      const headers = { Origin: baseURL! }
      // page.request shares the page's cookies, so this signs the page in.
      const signUp = await page.request.post('/api/auth/sign-up/email', {
        headers,
        data: { name: `Alerts ${who}`, email: `alerts-${who}@e2e.test`, password: PASSWORD, inviteCode: E2E_ENV.INVITE_CODE },
      })
      expect(signUp.status()).toBe(200)
      const onboarding = await page.request.post('/api/data/me/onboarding', { headers, data: { handle: `alerts-${who}` } })
      expect(onboarding.status()).toBe(200)
      const created = await page.request.post('/api/data/posts', { headers, data: { type: 'text', caption: `Alerts ${who}` } })
      expect(created.ok()).toBe(true)
      const postId: string = (await created.json()).data.id

      const nav = page.getByRole('navigation', { name: t.app.mainNavigation })
      const unreadLink = (count: number) => {
        const name =
          count === 0
            ? t.nav.alerts
            : (count === 1 ? t.nav.alertsUnread_one : count === 2 && lang === 'he' ? he.nav.alertsUnread_two : t.nav.alertsUnread_other)
                .replace('{{label}}', t.nav.alerts)
                .replace('{{count}}', String(count))
        return nav.getByRole('link', { name, exact: true })
      }

      try {
        await page.goto('/')
        await expect(unreadLink(1)).toBeVisible()

        for (const account of ['member', 'admin'] as const) {
          const other = await playwright.request.newContext({ baseURL, storageState: authFile(account), extraHTTPHeaders: headers })
          expect((await other.put(`/api/data/posts/${postId}/like`)).ok()).toBe(true)
          if (account === 'admin') {
            const comment = await other.post(`/api/data/posts/${postId}/comments`, { data: { body: 'עובד גם עם React 19?' } })
            expect(comment.ok()).toBe(true)
          }
          await other.dispose()
        }

        await page.goto('/alerts')
        await expect(page.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
        await expect(page.getByRole('heading', { level: 1, name: t.alerts.title })).toBeVisible()
        await expect(unreadLink(3)).toBeVisible()

        const fresh = page.getByRole('list', { name: t.alerts.new })
        const earlier = page.getByRole('list', { name: t.alerts.earlier })
        await expect(fresh.getByRole('listitem')).toHaveCount(3)
        await expect(earlier).toHaveCount(0)

        const [admin, member] = [isolate(ACCOUNTS.admin.name), isolate(ACCOUNTS.member.name)]
        const likeText = t.alerts.like.pair.replace('{{a}}', admin).replace('{{b}}', member)
        const like = fresh.getByRole('listitem').filter({ has: page.getByRole('link', { name: likeText }) })
        await expect(like.locator('[data-slot="avatar"]')).toHaveCount(2)
        await expect(fresh.getByRole('link', { name: t.alerts.comment.single.replace('{{a}}', admin) })).toBeVisible()
        await expect(fresh.getByText('עובד גם עם React 19?')).toHaveCSS('direction', 'rtl')

        const request = fresh.getByRole('listitem').filter({ hasText: priya })
        await expect(request.getByRole('link')).toHaveText(t.alerts.friendRequest.replace('{{a}}', isolate(priya)))
        await expect(request.getByRole('button', { name: t.friend.accept })).toBeVisible()
        await expect(request.getByRole('button', { name: t.friend.decline })).toBeVisible()

        const card = await box(like.locator('[data-slot="card"]'))
        if (phone) {
          expect(card.x).toBe(0)
          expect(card.width).toBe(width)
          expect(await smallTargets(page)).toEqual([])
        } else {
          expect(card.width).toBe(760)
          expect(Math.abs(card.x - (width - card.x - card.width))).toBeLessThanOrEqual(1)
        }
        // The unread dot is at the inline-end.
        const [dot, sentence] = [await box(like.locator('[data-slot="unread-dot"]')), await box(like.getByRole('link'))]
        expect(lang === 'he' ? dot.x < sentence.x : dot.x > sentence.x).toBe(true)
        expect(await noSidewaysScroll(page)).toBe(true)

        await like.getByRole('link').click()
        await expect(page).toHaveURL(new RegExp(`/p/${postId}$`))
        await expect(unreadLink(2)).toBeVisible()

        await unreadLink(2).click()
        await expect(fresh.getByRole('listitem')).toHaveCount(2)
        await expect(earlier.getByRole('listitem')).toHaveCount(1)

        await request.getByRole('button', { name: t.friend.accept }).click()
        await expect(request.getByRole('link')).toHaveText(t.alerts.nowFriends.replace('{{a}}', isolate(priya)))
        await expect(request.getByRole('button')).toHaveCount(0)

        await page.getByRole('button', { name: t.alerts.markAll }).click()
        await expect(fresh).toHaveCount(0)
        await expect(earlier.getByRole('listitem')).toHaveCount(3)
        await expect(unreadLink(0)).toBeVisible()
        await expect(page.getByRole('button', { name: t.alerts.markAll })).toHaveCount(0)

        await page.reload()
        await expect(earlier.getByRole('listitem')).toHaveCount(3)
        await expect(unreadLink(0)).toBeVisible()
      } finally {
        // The other specs read the shared feed.
        await page.request.delete(`/api/data/posts/${postId}`, { headers })
      }
    })
  })
}
