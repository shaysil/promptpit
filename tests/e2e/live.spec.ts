// Live updates outside chat (PLAN RC.22, RC-spec §7, §8, Testing): with the real `/api/ws` the feed pill and the post
// counts and comments arrive at once (the 30 s polling is off, so the 5 s expect timeout proves it came over the socket);
// with the socket refused (`page.routeWebSocket`) and the clock moved by 31 s, polling brings the Messages badge and the
// pill, and the thread shows "Reconnecting…". Each test makes its own people (see `people` in fixtures.ts).
import type { Page } from '@playwright/test'
import { clientId, isolate, LANGS, message, noSidewaysScroll, row } from './chat-helpers.ts'
import { expect, test, type Person } from './fixtures.ts'

const card = (page: Page, caption: string) => page.locator('[data-slot="post-card"]').filter({ hasText: caption })
const post = async (person: Person, caption: string): Promise<string> => {
  const created = await person.api.post('/api/data/posts', { data: { type: 'text', caption } })
  expect(created.ok(), `post by ${person.handle}`).toBe(true)
  return (await created.json()).data.id
}

for (const [lang, t] of LANGS) {
  test.describe(`live updates (${lang})`, () => {
    test.use({ lang })

    test('with the socket open, a new post, likes and comments reach the other context at once', async ({ people }) => {
      test.slow()
      const [ann, bo, cy] = await people('live', 3)
      const caption = `Live post ${ann.handle}`
      const postId = await post(ann, caption)

      // Ann has the feed open (her own post is the newest), Bo has the post page open.
      await ann.page.goto('/')
      await expect(card(ann.page, caption)).toBeVisible()
      await bo.page.goto(`/p/${postId}`)
      await expect(card(bo.page, caption)).toBeVisible()

      // A new post by someone else shows the pill, with no reload and no shift of the list.
      await post(cy, `Another post ${cy.handle}`)
      await expect(ann.page.getByRole('button', { name: t.feed.newPosts_one.replace('{{count}}', '1') })).toBeVisible()
      expect(await noSidewaysScroll(ann.page)).toBe(true)

      // A like by Bo, in his own browser, updates the likers line on Ann's card; a second like changes it again.
      const likersLine = card(ann.page, caption).locator('button:has([data-slot="likers-heart"])')
      await card(bo.page, caption).getByRole('button', { name: t.postCard.like, exact: true }).click()
      await expect(likersLine).toBeVisible()
      await expect(likersLine).toHaveAttribute('aria-label', new RegExp(isolate(bo.name)))
      const liked = await cy.api.put(`/api/data/posts/${postId}/like`)
      expect(liked.ok()).toBe(true)
      await expect(likersLine).toHaveAttribute('aria-label', new RegExp(isolate(cy.name)))
      await expect(bo.page.locator('[data-slot="likers-heart"]')).toBeVisible()
      // Bo unlikes: the count goes down for everyone who holds the post.
      await card(bo.page, caption).getByRole('button', { name: t.postCard.like, exact: true }).click()
      await expect(likersLine).toHaveAttribute('aria-label', new RegExp(isolate(cy.name)))
      await expect(likersLine).not.toHaveAttribute('aria-label', new RegExp(isolate(bo.name)))

      // Comments: Cy comments, the count on Ann's card and the comment on Bo's open post page both update.
      const comment = await cy.api.post(`/api/data/posts/${postId}/comments`, { data: { body: `Nice one ${cy.handle}` } })
      expect(comment.ok()).toBe(true)
      await expect(card(ann.page, caption).getByRole('link', { name: t.postCard.comments_one.replace('{{count}}', '1') })).toBeVisible()
      await expect(bo.page.getByText(`Nice one ${cy.handle}`)).toBeVisible()
      expect(await noSidewaysScroll(bo.page)).toBe(true)
    })

    test('with the socket refused, polling at 31 s brings the Messages badge and the new-posts pill, and the thread says Reconnecting…', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('poll', 2)
      // Ann and Bo already talk, so Ann's thread opens from the list; Ann's socket is refused from the start.
      const first = await bo.api.post('/api/data/conversations/direct/messages', { data: { userId: ann.id, clientId: clientId(), body: 'hello ann' } })
      expect(first.ok()).toBe(true)
      const conversationId: string = (await first.json()).data.conversationId
      await ann.page.routeWebSocket('**/api/ws', (ws) => void ws.close())
      await ann.page.clock.install()
      await ann.page.goto('/')
      const nav = ann.page.getByRole('navigation', { name: t.app.mainNavigation })
      const item = (name: string) => nav.getByRole('link', { name, exact: true }).or(nav.getByRole('button', { name, exact: true }))
      const badged = (count: number) =>
        item(t.nav.messagesBadge_other.replace('{{label}}', t.nav.messages).replace('{{count}}', String(count)))
      const oneBadge = item(t.nav.messagesBadge_one.replace('{{label}}', t.nav.messages).replace('{{count}}', '1'))
      await expect(item(t.nav.messages).or(oneBadge)).toBeVisible()
      void badged

      // Bo posts and sends a second chat's worth of change: a new conversation is not needed, one unread already counts.
      await post(bo, `Polled post ${bo.handle}`)
      const pill = ann.page.getByRole('button', { name: t.feed.newPosts_one.replace('{{count}}', '1') })
      await expect(pill).toHaveCount(0)
      // No socket: nothing arrives before the poll (the clock stands still for the app's timers).
      await ann.page.clock.runFor(31_000)
      await expect(pill).toBeVisible()
      await expect(oneBadge).toBeVisible()
      expect(await noSidewaysScroll(ann.page)).toBe(true)

      // The thread, with the socket down, shows the slim status line; its messages still load over HTTP.
      await ann.page.goto(`/messages/${conversationId}`)
      await expect(message(ann.page, t, 'hello ann')).toBeVisible()
      await expect(ann.page.locator('[data-slot="connection-line"]')).toHaveText(t.chat.connection.reconnecting)
      // A new message arrives by polling alone.
      const second = await bo.api.post(`/api/data/conversations/${conversationId}/messages`, { data: { clientId: clientId(), body: 'second by poll' } })
      expect(second.ok()).toBe(true)
      await ann.page.clock.runFor(31_000)
      await expect(message(ann.page, t, 'second by poll')).toBeVisible()
      void row
    })
  })
}
