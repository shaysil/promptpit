// Offline sends (PLAN RC.22, RC-spec §8): a message sent while the browser is offline shows "Sending…", is retried with the
// same client id on reconnect, and arrives once on both sides. Two contexts on the real `/api/ws`.
import { expect, test } from './fixtures.ts'
import { composer, LANGS, message, noSidewaysScroll, row, send } from './chat-helpers.ts'

for (const [lang, t] of LANGS) {
  test.describe(`offline chat (${lang})`, () => {
    test.use({ lang })

    test('a message sent offline shows Sending…, and once back online it is one bubble on both sides', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('off', 2)
      await ann.page.goto(`/messages/to/${bo.handle}`)
      await send(ann.page, t, 'first, online')
      await expect(ann.page).toHaveURL(/\/messages\/[^/?#]+$/)
      const conversationId = new URL(ann.page.url()).pathname.split('/').pop()!
      await bo.page.goto('/messages')
      await expect(row(bo.page, ann.name)).toBeVisible()
      await row(bo.page, ann.name).click()
      await expect(message(bo.page, t, 'first, online')).toBeVisible()

      // Ann goes offline and sends: the bubble says Sending…, Bo gets nothing.
      await ann.context.setOffline(true)
      await send(ann.page, t, 'sent offline')
      const pending = message(ann.page, t, 'sent offline')
      await expect(pending).toBeVisible()
      await expect(pending.getByText(t.chat.thread.sending)).toBeVisible()
      await expect(composer(ann.page, t)).toHaveValue('')
      expect(await noSidewaysScroll(ann.page)).toBe(true)
      await expect(message(bo.page, t, 'sent offline')).toHaveCount(0)

      // Back online: the socket reconnects, the queue retries with the same client id, and the one message arrives.
      await ann.context.setOffline(false)
      await expect(message(bo.page, t, 'sent offline')).toHaveCount(1)
      await expect(pending).toHaveCount(1)
      await expect(pending.getByText(t.chat.thread.sending)).toHaveCount(0)
      await expect(message(ann.page, t, 'sent offline')).toHaveCount(1)
      // The server stored it once (a retry racing the reconnect catch-up would have stored it twice).
      const stored = await bo.api.get(`/api/data/conversations/${conversationId}/messages`)
      expect(stored.ok()).toBe(true)
      const items: { body?: string }[] = (await stored.json()).data.items
      expect(items.filter((m) => m.body === 'sent offline')).toHaveLength(1)
      await expect(message(ann.page, t, 'sent offline')).toHaveCount(1)
    })

    test('the very first message of a chat, sent offline, creates the conversation once when back online', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('offfirst', 2)
      await bo.page.goto('/messages')
      await expect(bo.page.getByText(t.messages.empty, { exact: true })).toBeVisible()
      await ann.page.goto(`/messages/to/${bo.handle}`)
      await expect(composer(ann.page, t)).toBeVisible()
      await ann.context.setOffline(true)
      await send(ann.page, t, 'hello, offline')
      await expect(message(ann.page, t, 'hello, offline').getByText(t.chat.thread.sending)).toBeVisible()
      await ann.context.setOffline(false)
      // One conversation row for Bo, and its thread has the message once.
      await expect(row(bo.page, ann.name)).toHaveCount(1)
      await row(bo.page, ann.name).click()
      await expect(message(bo.page, t, 'hello, offline')).toHaveCount(1)
      await expect(ann.page).toHaveURL(/\/messages\/[^/?#]+$/)
      await expect(message(ann.page, t, 'hello, offline')).toHaveCount(1)
      await expect(message(ann.page, t, 'hello, offline').getByText(t.chat.thread.sending)).toHaveCount(0)
    })

    test('after 2 minutes offline the message says Not sent with Retry and Delete; Retry delivers it once', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('offretry', 2)
      await ann.page.clock.install()
      await ann.page.goto(`/messages/to/${bo.handle}`)
      await send(ann.page, t, 'first, online')
      await expect(ann.page).toHaveURL(/\/messages\/[^/?#]+$/)
      await bo.page.goto('/messages')
      await expect(row(bo.page, ann.name)).toBeVisible()
      await row(bo.page, ann.name).click()
      await expect(message(bo.page, t, 'first, online')).toBeVisible()

      await ann.context.setOffline(true)
      await send(ann.page, t, 'will not make it')
      const pending = message(ann.page, t, 'will not make it')
      await expect(pending.getByText(t.chat.thread.sending)).toBeVisible()
      await ann.page.clock.fastForward('02:05')
      await expect(pending.getByRole('alert')).toHaveText(t.chat.thread.notSent)
      await expect(pending.getByRole('button', { name: t.chat.thread.retry })).toBeVisible()
      await expect(pending.getByRole('button', { name: t.chat.thread.delete })).toBeVisible()
      await expect(message(bo.page, t, 'will not make it')).toHaveCount(0)

      await ann.context.setOffline(false)
      await pending.getByRole('button', { name: t.chat.thread.retry }).click()
      await expect(message(bo.page, t, 'will not make it')).toHaveCount(1)
      await expect(pending.getByRole('alert')).toHaveCount(0)
      await expect(message(ann.page, t, 'will not make it')).toHaveCount(1)
    })
  })
}
