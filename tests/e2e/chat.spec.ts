// Direct chat over the real `/api/ws` (PLAN RC.22, RC-spec §4, §6, Testing): two people in two browser contexts, each with
// its own socket, as the specs say. Every test makes its own pair (see `people` in fixtures.ts), so the four project and
// language runs never share a conversation. Events cross between the contexts through the server's hub; the 30 s polling
// stops while the socket is open, so a change that shows within the 5 s expect timeout came over the socket.
import { expect, test } from './fixtures.ts'
import { composer, isolate, LANGS, log, message, noSidewaysScroll, row, send, THREAD_URL } from './chat-helpers.ts'

for (const [lang, t] of LANGS) {
  test.describe(`direct chat (${lang})`, () => {
    test.use({ lang })

    test('the socket reaches the real server, and a message, Seen, typing, an edit and a delete cross live', async ({ people, baseURL }) => {
      test.slow()
      const [ann, bo] = await people('dm', 2)

      // The real `/api/ws`: the page's socket opens against the dev server's own origin, with the session cookie.
      const socket = ann.page.waitForEvent('websocket', (ws) => new URL(ws.url()).pathname === '/api/ws')
      await ann.page.goto(`/messages/to/${bo.handle}`)
      const ws = await socket
      expect(ws.url()).toBe(`${baseURL!.replace('http', 'ws')}/api/ws`)
      expect(ws.isClosed()).toBe(false)
      // The server answers on that socket: Ann's own first message comes back to her as an event (JSON `{ t, … }`).
      const frame = ws.waitForEvent('framereceived')
      await expect(composer(ann.page, t)).toBeVisible()
      await bo.page.goto('/messages')
      await expect(bo.page.getByText(t.messages.empty, { exact: true })).toBeVisible()

      // Ann sends the first message: the conversation row appears at Bo's list with no reload.
      await expect(row(bo.page, ann.name)).toHaveCount(0)
      await send(ann.page, t, 'hello from ann')
      expect(JSON.parse(String((await frame).payload))).toHaveProperty('t')
      await expect(ann.page).toHaveURL(THREAD_URL)
      await expect(message(ann.page, t, 'hello from ann')).toBeVisible()
      await expect(row(bo.page, ann.name)).toBeVisible()
      await row(bo.page, ann.name).click()
      await expect(message(bo.page, t, 'hello from ann')).toBeVisible()
      await expect(composer(bo.page, t)).toBeVisible()

      // Bo has the thread open and focused, so Ann's message is Seen, at once.
      const receipt = log(ann.page, t).locator('[data-slot="receipt-line"]')
      await expect(receipt).toHaveText(t.chat.receipt.seen)
      // "Under" a message, by position: the line sits below that bubble.
      const under = async (text: string) => {
        const [line, bubble] = [await receipt.boundingBox(), await message(ann.page, t, text).boundingBox()]
        return line !== null && bubble !== null && line.y >= bubble.y + bubble.height - 1
      }
      await expect.poll(() => under('hello from ann')).toBe(true)

      // Typing: Bo types, Ann sees the line with Bo's name; sending clears it, and the reply arrives live. (The repo reports
      // typing at most every 3 s, so this is Bo's first keystroke.)
      const typing = ann.page.locator('[data-slot="typing-line"]')
      await composer(bo.page, t).pressSequentially('hi ann', { delay: 30 })
      await expect(typing).toHaveText(t.chat.typing.one.replace('{{name}}', isolate(bo.name)))
      await bo.page.getByRole('button', { name: t.chat.composer.send, exact: true }).click()
      await expect(typing).toHaveText('')
      await expect(message(ann.page, t, 'hi ann')).toBeVisible()

      // Seen moves to the newest of Ann's messages once Bo has it open.
      await send(ann.page, t, 'second one')
      await expect(message(bo.page, t, 'second one')).toBeVisible()
      await expect(receipt).toHaveCount(1)
      await expect(receipt).toHaveText(t.chat.receipt.seen)
      await expect.poll(() => under('second one')).toBe(true) // the newest of Ann's messages, so it moved from the first
      expect(await noSidewaysScroll(ann.page)).toBe(true)
      expect(await noSidewaysScroll(bo.page)).toBe(true)

      // Edit: Ann edits her newest message, and Bo sees the new text with "edited".
      const own = message(ann.page, t, 'second one')
      await own.getByRole('button', { name: t.chat.thread.options }).click()
      await ann.page.getByRole('menuitem', { name: t.chat.thread.edit }).click()
      const editor = ann.page.getByRole('combobox', { name: t.chat.thread.editLabel })
      await expect(editor).toBeFocused()
      await editor.fill('second one, fixed')
      await ann.page.getByRole('button', { name: t.common.save, exact: true }).click()
      await expect(message(bo.page, t, 'second one, fixed')).toBeVisible()
      await expect(message(bo.page, t, 'second one, fixed').getByText(t.chat.thread.edited)).toBeVisible()
      await expect(message(ann.page, t, 'second one, fixed').getByText(t.chat.thread.edited)).toBeVisible()

      // Delete: the message is replaced for everyone by "Message deleted".
      await message(ann.page, t, 'second one, fixed').getByRole('button', { name: t.chat.thread.options }).click()
      await ann.page.getByRole('menuitem', { name: t.chat.thread.delete }).click()
      await ann.page.getByRole('dialog', { name: t.chat.thread.deleteTitle }).getByRole('button', { name: t.chat.thread.delete }).click()
      await expect(message(bo.page, t, t.chat.thread.deleted)).toBeVisible()
      await expect(message(bo.page, t, 'second one, fixed')).toHaveCount(0)
      await expect(message(ann.page, t, t.chat.thread.deleted)).toBeVisible()
    })

    test('a message in a chat that is not open raises the Messages badge and the row, and opening it clears both', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('badge', 2)
      await ann.page.goto(`/messages/to/${bo.handle}`)
      await expect(composer(ann.page, t)).toBeVisible()
      // Bo is on the People page, not in the chat: nothing opens by itself, the badge counts one conversation.
      // Before Ann sends, Bo's page must hold its first unread count and its socket, so the message is a change it hears:
      // an event that lands while that first read is still in flight joins it (TanStack Query), and the read may predate the
      // message. Without the socket, the news waits for the 30 s poll, outside the 5 s of the checks below.
      const firstCount = bo.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/data/conversations/unread')
      await bo.page.goto('/people')
      await firstCount
      // Ann's header shows Bo as online once the server holds Bo's socket.
      await expect(ann.page.getByText(t.messages.online, { exact: true })).toBeVisible()
      const nav = bo.page.getByRole('navigation', { name: t.app.mainNavigation })
      // From 1120 px the item opens the dock's list (a button); below it is a link. Same accessible name.
      const item = (name: string) => nav.getByRole('link', { name, exact: true }).or(nav.getByRole('button', { name, exact: true }))
      const badged = item(t.nav.messagesBadge_one.replace('{{label}}', t.nav.messages).replace('{{count}}', '1'))
      await expect(item(t.nav.messages)).toBeVisible()
      await send(ann.page, t, 'are you there?')
      await expect(message(ann.page, t, 'are you there?')).toBeVisible()
      await expect(badged).toBeVisible()
      await expect(bo.page.getByRole('dialog', { name: ann.name })).toHaveCount(0)

      // The list row is unread; opening the thread reads it, so the badge goes.
      await bo.page.goto('/messages')
      const unread = row(bo.page, ann.name)
      // A full app load from cold (the dev server serves the modules again): the row gets more than the usual 5 s.
      await expect(unread).toBeVisible({ timeout: 15_000 })
      await expect(unread).toHaveAccessibleDescription(new RegExp(t.messages.unread_one.replace('{{count}}', '1')))
      await unread.click()
      await expect(message(bo.page, t, 'are you there?')).toBeVisible()
      await expect(item(t.nav.messages)).toBeVisible()
      await expect(badged).toHaveCount(0)
      await expect(bo.page.getByRole('dialog', { name: ann.name })).toHaveCount(0)
    })

    test('a message that lands while the first unread count is still in flight still raises the badge', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('badge-race', 2)
      await ann.page.goto(`/messages/to/${bo.handle}`)
      await expect(composer(ann.page, t)).toBeVisible()
      // Bo's first unread read gets its answer (no unread) from the server at once, but the page receives it only after Ann's
      // message is in: the event reaches Bo's page while that read is in flight, and the read predates the message.
      let release!: () => void
      const held = new Promise<void>((resolve) => (release = resolve))
      let first = true
      await bo.page.route('**/api/data/conversations/unread', async (route) => {
        if (!first) return route.continue()
        first = false
        const response = await route.fetch()
        await held
        await route.fulfill({ response })
      })
      const bosSocket = bo.page.waitForEvent('websocket', (ws) => new URL(ws.url()).pathname === '/api/ws')
      await bo.page.goto('/people')
      // Ann's header shows Bo as online once the server holds Bo's socket.
      await expect(ann.page.getByText(t.messages.online, { exact: true })).toBeVisible()
      await send(ann.page, t, 'are you there?')
      await expect(message(ann.page, t, 'are you there?')).toBeVisible()
      // Only when the event is at Bo's page, with the first read still held, is the race on.
      await (await bosSocket).waitForEvent('framereceived', { predicate: (f) => String(f.payload).includes('"message.new"') })
      release()
      const nav = bo.page.getByRole('navigation', { name: t.app.mainNavigation })
      const badged = nav
        .getByRole('link', { name: t.nav.messagesBadge_one.replace('{{label}}', t.nav.messages).replace('{{count}}', '1'), exact: true })
        .or(nav.getByRole('button', { name: t.nav.messagesBadge_one.replace('{{label}}', t.nav.messages).replace('{{count}}', '1'), exact: true }))
      await expect(badged).toBeVisible()
    })
  })
}
