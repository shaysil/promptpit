// Group chat over the real `/api/ws` (PLAN RC.22, RC-spec §5, §6): four people in four browser contexts, friends of each
// other, made for the test (see `people` in fixtures.ts). Ann creates the group with Bo and Cy; Dee is added later and sees
// only what came after; a mention gives Cy an alert in the other context, live, that opens the message.
import { expect, test } from './fixtures.ts'
import { composer, isolate, LANGS, log, message, noSidewaysScroll, row, send } from './chat-helpers.ts'

for (const [lang, t] of LANGS) {
  test.describe(`group chat (${lang})`, () => {
    test.use({ lang })

    test('create, add, Seen by, and a mention gives an alert in the other context', async ({ people }) => {
      test.slow()
      const [ann, bo, cy, dee] = await people('grp', 4)
      const group = `Study ${ann.handle}`
      const system = (key: 'created' | 'added', actor: string, target?: string) =>
        t.chat.system[key].replace('{{actor}}', isolate(actor)).replace('{{target}}', isolate(target ?? ''))
      const systemLine = (page: typeof ann.page, text: string) => page.locator('[data-slot="system-line"]').filter({ hasText: text })

      await bo.page.goto('/messages')
      await expect(bo.page.getByText(t.messages.empty, { exact: true })).toBeVisible()
      await cy.page.goto('/alerts')
      await dee.page.goto('/messages')
      await expect(dee.page.getByText(t.messages.empty, { exact: true })).toBeVisible()

      // Create: a name and two friends.
      await ann.page.goto('/messages/new')
      await ann.page.getByLabel(t.chat.newGroup.nameLabel).fill(group)
      const create = ann.page.getByRole('button', { name: t.chat.newGroup.create, exact: true })
      await expect(create).toBeDisabled()
      await ann.page.getByRole('checkbox', { name: new RegExp(bo.handle) }).click()
      await ann.page.getByRole('checkbox', { name: new RegExp(cy.handle) }).click()
      expect(await noSidewaysScroll(ann.page)).toBe(true)
      await create.click()
      await expect(ann.page).toHaveURL(/\/messages\/[^/?#]+$/)
      await expect(ann.page.getByRole('heading', { level: 1, name: group })).toBeVisible()
      await expect(systemLine(ann.page, system('created', ann.name))).toBeVisible()

      // Bo's list shows the group with no reload; Bo opens it. Dee, not a member yet, sees nothing.
      await expect(row(bo.page, group)).toBeVisible()
      await row(bo.page, group).click()
      await expect(systemLine(bo.page, system('created', ann.name))).toBeVisible()
      await expect(composer(bo.page, t)).toBeVisible()
      await expect(dee.page.getByText(t.messages.empty, { exact: true })).toBeVisible()

      // A message before Dee joins; Bo has the thread open, so it is "Seen by 1 person".
      await send(ann.page, t, 'before dee')
      await expect(message(bo.page, t, 'before dee')).toBeVisible()
      await expect(ann.page.getByRole('button', { name: t.chat.receipt.seenBy_one.replace('{{count}}', '1') })).toBeVisible()

      // Add: Ann adds her friend Dee from the group info. Bo sees the system line live; Dee gets the group.
      await ann.page.getByRole('link', { name: t.chat.thread.info }).click()
      await ann.page.getByRole('button', { name: t.chat.info.add, exact: true }).click()
      await ann.page.getByRole('checkbox', { name: new RegExp(dee.handle) }).click()
      await ann.page.getByRole('button', { name: t.chat.info.addSubmit_one.replace('{{count}}', '1') }).click()
      await expect(ann.page.getByRole('button', { name: t.chat.info.add, exact: true })).toBeVisible()
      await ann.page.goBack()
      await expect(systemLine(ann.page, system('added', ann.name, dee.name))).toBeVisible()
      await expect(systemLine(bo.page, system('added', ann.name, dee.name))).toBeVisible()
      await expect(row(dee.page, group)).toBeVisible()
      await row(dee.page, group).click()
      await expect(systemLine(dee.page, system('added', ann.name, dee.name))).toBeVisible()
      // New members see the messages from when they joined.
      await expect(message(dee.page, t, 'before dee')).toHaveCount(0)
      await expect(systemLine(dee.page, system('created', ann.name))).toHaveCount(0)

      // Mention: Bo mentions Cy. Cy is on Alerts in another context: the alert appears at once, and opens the message.
      await composer(bo.page, t).pressSequentially(`hello @${cy.handle}`)
      await bo.page.getByRole('option', { name: new RegExp(cy.handle) }).click()
      await bo.page.getByRole('button', { name: t.chat.composer.send, exact: true }).click()
      await expect(message(dee.page, t, 'hello')).toBeVisible()
      const alert = cy.page
        .getByRole('list', { name: t.alerts.new })
        .getByRole('link', { name: t.alerts.mention.group.replace('{{a}}', isolate(bo.name)).replace('{{name}}', isolate(group)) })
      await expect(alert).toBeVisible()
      expect(await noSidewaysScroll(cy.page)).toBe(true)
      await alert.click()
      await expect(cy.page).toHaveURL(/\/messages\/[^/?#]+#m-[^/?#]+$/)
      // The highlight lasts a few seconds: look at it first, before anything else is checked.
      const target = message(cy.page, t, 'hello')
      await expect(target).toHaveAttribute('data-highlighted', 'true')
      await expect(cy.page.getByRole('heading', { level: 1, name: group })).toBeVisible()
      // Cy sees the whole history from the start, and Dee's join.
      await expect(message(cy.page, t, 'before dee')).toBeVisible()
      await expect(log(cy.page, t).getByText(system('added', ann.name, dee.name))).toBeVisible()
    })
  })
}
