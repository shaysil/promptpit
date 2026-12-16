// The size of the chat controls (IM + RC milestone UI pass, SPEC §7): the message box keeps the row beside its buttons in the 328 px
// dock window (from 1120 px) and on the phone thread, and the controls of the window and of a code block are 44 px boxes. A
// person made for the test writes to a friend and sends a code block, so the real layout is measured, not the class names.
import type { Locator, Page } from '@playwright/test'
import { LANGS } from './chat-helpers.ts'
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

/** The border box of every button or link the locator matches is at least 44 x 44 px (a `hit-area` pseudo-element is not enough). */
async function expectBoxes44(controls: Locator) {
  const boxes = await controls.evaluateAll((els) =>
    els.map((el) => {
      const { width, height } = el.getBoundingClientRect()
      return `${el.getAttribute('aria-label') ?? el.textContent?.trim()}: ${Math.round(width)} x ${Math.round(height)}`
    }),
  )
  for (const box of boxes) {
    const [, w, h] = /(\d+) x (\d+)$/.exec(box)!
    expect(Number(w) >= 44 && Number(h) >= 44, box).toBe(true)
  }
}

const widthOf = async (target: Locator) => (await target.boundingBox())!.width

async function openChat(page: Page, handle: string, messageLabel: string) {
  await page.goto(`/u/${handle}`)
  // In the page body only: the top bar's "Messages" button also contains the word "Message" in English.
  await page.getByRole('main').getByRole('button', { name: messageLabel }).click()
}

for (const [lang, t] of LANGS) {
  test.describe(`chat layout (${lang})`, () => {
    test.use({ lang })

    test('the message box keeps the row, and the window and code block controls are 44 px', async ({ people }, testInfo) => {
      test.slow()
      const [ann, bo] = await people('layout', 2)
      const page = ann!.page
      const desktop = testInfo.project.name === 'desktop'
      await openChat(page, bo!.handle, t.chat.start.message)
      // From 1120 px the Message button opens a dock window (328 px wide); below it, the thread page.
      const scope = desktop ? page.getByRole('dialog', { name: bo!.name }) : page.locator('main')
      const box = scope.getByRole('combobox', { name: t.chat.composer.label })
      await expect(box).toBeVisible({ timeout: 20_000 })
      // The row is 328 px (the dock) or 390 px (the phone): the box is most of it, not a sliver beside three controls.
      expect(await widthOf(box)).toBeGreaterThanOrEqual(desktop ? 150 : 200)

      // The Send button keeps its name when only its icon shows.
      const send = scope.getByRole('button', { name: t.chat.composer.send, exact: true })
      await expect(send).toBeVisible()
      expect((await send.boundingBox())!.width).toBeGreaterThanOrEqual(44)

      // A code block: its Copy button is a 44 px box.
      await scope.getByRole('button', { name: t.chat.composer.codeBlock }).click()
      await scope.getByRole('textbox', { name: t.chat.composer.codeText, exact: true }).fill('const a = 1')
      await send.click()
      const copy = scope.getByRole('button', { name: t.chat.code.copy, exact: true })
      await expect(copy).toBeVisible()
      await expectBoxes44(copy)

      if (desktop) {
        // Minimize, Open full page and Close of the window.
        await expectBoxes44(
          scope.locator('header').getByRole('button').or(scope.locator('header').getByRole('link')),
        )
      }
      expect(await smallTargets(page)).toEqual([])
    })
  })
}
