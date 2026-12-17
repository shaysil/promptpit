// One happy path each for flows no other spec walks end to end (owner request 2026-12-16, coverage table in the task report):
// a reaction chosen by keyboard and seen live by the author; the chat bubble with its unread badge. English and Hebrew, phone
// and desktop (the bubble is the desktop one). Every test makes its own people (see `people` in fixtures.ts).
// TODO: these are placeholders. Delete the reaction and the chat bubble tests when UX.10 (`reactions.spec.ts`,
// `chat-bubble.spec.ts`) lands: they cover the same flows in full. (The Code post test went when MK.17 landed: `code-post.spec.ts`, `market.spec.ts`.)
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { clientId, isolate } from './chat-helpers.ts'
import { expect, test } from './fixtures.ts'

const LANGS = [
  ['en', en],
  ['he', he],
] as const

for (const [lang, t] of LANGS) {
  test.describe(`smoke flows (${lang})`, () => {
    test.use({ lang })

    test('a reaction chosen from the keyboard shows on the card, and reaches the author live', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('smk-react', 2)
      const caption = `React to me ${ann.handle}`
      const created = await ann.api.post('/api/data/posts', { data: { type: 'text', caption } })
      expect(created.ok()).toBe(true)
      const postId: string = (await created.json()).data.id
      const card = (page: typeof ann.page) => page.locator('[data-slot="post-card"]').filter({ hasText: caption })
      await ann.page.goto(`/p/${postId}`)
      await expect(card(ann.page)).toBeVisible()
      await bo.page.goto(`/p/${postId}`)

      // Focus Like and press ArrowUp: the picker opens (a hold opens it too), and Fire is chosen.
      const like = card(bo.page).getByRole('button', { name: t.postCard.like, exact: true })
      await like.focus()
      await bo.page.keyboard.press('ArrowUp')
      const picker = bo.page.getByRole('menu', { name: t.reactions.pickerLabel })
      await expect(picker).toBeVisible()
      await picker.getByRole('menuitemradio', { name: t.reactions.name.fire }).click()
      await expect(card(bo.page).getByRole('button', { name: t.reactions.name.fire, exact: true })).toHaveAttribute('aria-pressed', 'true')

      // Ann's open card counts it, with no reload.
      await expect(card(ann.page).getByRole('button', { name: t.postCard.likes_one.replace('{{count}}', '1'), exact: true })).toBeVisible()
      // Ann is alerted that Bo reacted.
      await ann.page.goto('/alerts')
      // The link's name says the reaction by its name, not its glyph (UX-spec §8.7): "Bo reacted Fire to your post".
      const reacted = t.alerts.reaction.single.replace('{{a}}', isolate(bo.name)).replace('{{glyph}}', isolate(t.reactions.name.fire))
      await expect(ann.page.getByRole('list', { name: t.alerts.new }).getByRole('link', { name: reacted })).toBeVisible()
    })

    test('the chat bubble shows the unread count, opens the list, and a row opens the chat window', async ({ people }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'the bubble is the 1120 px and wider layout')
      test.slow()
      const [ann, bo] = await people('smk-bubble', 2)
      await ann.page.goto('/people')
      const bubble = ann.page.locator('[data-slot="chat-bubble"]')
      await expect(bubble).toBeVisible()
      await expect(bubble).toHaveAccessibleName(t.dock.bubble.open)
      // Bo sends: the badge appears on Ann's bubble by the socket.
      const first = await bo.api.post('/api/data/conversations/direct/messages', { data: { userId: ann.id, clientId: clientId(), body: 'hello bubble' } })
      expect(first.ok()).toBe(true)
      await expect(bubble).toHaveAccessibleName(t.dock.bubble.openUnread_one.replace('{{count}}', '1'))
      await bubble.click()
      await ann.page.locator('[data-slot="chat-bubble-panel"]').getByRole('button', { name: new RegExp(bo.name) }).first().click()
      const window = ann.page.getByRole('dialog', { name: bo.name })
      await expect(window).toBeVisible()
      await expect(window.getByRole('log', { name: t.chat.thread.messages }).getByText('hello bubble')).toBeVisible()
      await expect(window.getByRole('combobox', { name: t.chat.composer.label })).toBeVisible()
      await expect(bubble).toHaveAccessibleName(t.dock.bubble.open)
    })
  })
}
