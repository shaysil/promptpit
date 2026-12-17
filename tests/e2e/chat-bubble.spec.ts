// The chat bubble (UX-spec §6, task UX.10): the desktop dock's launcher with Pit thinking, at 1280 x 800 and at 1120 x 700 (the
// narrowest width that has it), English and Hebrew. Phone runs skip: below 1120 px the bubble does not exist (the last test
// checks 1119 px too). Every test makes its own people (see `people` in fixtures.ts) and has them message the person under test.
import type { Locator, Page } from '@playwright/test'
import { clientId, isolate, LANGS } from './chat-helpers.ts'
import { expect, test, type Person } from './fixtures.ts'

const SIZES = [
  { width: 1280, height: 800 },
  { width: 1120, height: 700 },
] as const

const bubbleOf = (page: Page) => page.locator('[data-slot="chat-bubble"]')
const panelOf = (page: Page) => page.locator('[data-slot="chat-bubble-panel"]')
const navMessages = (page: Page) => page.locator('[data-slot="nav-messages"]')
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `from` writes to `to` (a direct chat starts with the first message); `to` then has one more unread conversation. */
async function say(from: Person, to: Person, body: string) {
  const sent = await from.api.post('/api/data/conversations/direct/messages', { data: { userId: to.id, clientId: clientId(), body } })
  expect(sent.ok(), `${from.handle} writes to ${to.handle}`).toBe(true)
}

/** Opens the bubble's panel and chooses the chat with `who` (the row's name carries the person's name). */
async function openChatFromBubble(page: Page, who: Person) {
  await bubbleOf(page).click()
  await panelOf(page).getByRole('button', { name: new RegExp(escapeRe(who.name)) }).first().click()
  await expect(panelOf(page)).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: who.name })).toBeVisible()
}

/** Where the bubble stands: at the inline-end corner, so the right in English and the left in Hebrew (UX-spec §6.2, D2). */
async function expectCorner(page: Page, lang: 'en' | 'he') {
  const box = (await bubbleOf(page).boundingBox())!
  const view = page.viewportSize()!
  expect(box.width).toBeCloseTo(56, 0)
  expect(box.height).toBeCloseTo(56, 0)
  // 16 px from the side edge and 16 px from the bottom.
  if (lang === 'he') expect(box.x).toBeCloseTo(16, 0)
  else expect(view.width - (box.x + box.width)).toBeCloseTo(16, 0)
  expect(view.height - (box.y + box.height)).toBeCloseTo(16, 0)
}

type Box = { x: number; y: number; width: number; height: number }
const apart = (a: Box, b: Box) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
const boxOf = async (locator: Locator) => (await locator.boundingBox())!

for (const [lang, t] of LANGS) {
  test.describe(`chat bubble (${lang})`, () => {
    test.use({ lang })
    test.skip(({ isMobile }) => isMobile, 'the bubble is the 1120 px and wider layout')

    for (const size of SIZES) {
      test.describe(`${size.width} x ${size.height}`, () => {
        test.use({ viewport: size })

        test('the bubble shows with Pit and a badge that matches the Messages item; it opens the panel, and a row opens a chat window', async ({ people }) => {
          test.slow()
          const [ann, bo] = await people(`cb-basic${size.width}`, 2)
          const page = ann.page
          await page.goto('/people')
          const bubble = bubbleOf(page)
          // The first load may wait for the dev server to compile the dock chunk.
          await expect(bubble).toBeVisible({ timeout: 30_000 })
          await expect(bubble).toHaveAccessibleName(t.dock.bubble.open)
          await expect(bubble.locator('svg[data-expression="thinking"]')).toBeVisible()
          await expect(bubble.getByText('1', { exact: true })).toHaveCount(0)
          await expectCorner(page, lang)

          // Bo writes: the badge appears by the socket, with the number of the Messages item of the top bar.
          await say(bo, ann, 'hello bubble')
          await expect(bubble).toHaveAccessibleName(t.dock.bubble.openUnread_one.replace('{{count}}', '1'))
          await expect(bubble.getByText('1', { exact: true })).toBeVisible()
          await expect(navMessages(page)).toHaveAccessibleName(t.nav.messagesBadge_one.replace('{{label}}', t.nav.messages).replace('{{count}}', '1'))

          // The bubble opens the list of chats above it; a row closes it and opens that chat as a window, with the focus in its message box.
          await bubble.click()
          await expect(bubble).toHaveAttribute('aria-expanded', 'true')
          const panel = panelOf(page)
          await expect(panel.getByRole('list', { name: t.dock.listTitle })).toBeVisible()
          await expect(panel.getByRole('link', { name: t.dock.seeAll })).toBeVisible()
          const panelBox = await boxOf(panel)
          const bubbleBox = await boxOf(bubble)
          expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(bubbleBox.y)
          await panel.getByRole('button', { name: new RegExp(escapeRe(bo.name)) }).first().click()
          await expect(panel).toHaveCount(0)
          const window = page.getByRole('dialog', { name: bo.name })
          await expect(window).toBeVisible()
          await expect(window.getByRole('log', { name: t.chat.thread.messages }).getByText('hello bubble')).toBeVisible()
          await expect(window.getByRole('combobox', { name: t.chat.composer.label })).toBeFocused()
          // The chat is read: the badge and the Messages item go back to their plain names.
          await expect(bubble).toHaveAccessibleName(t.dock.bubble.open)
          await expect(navMessages(page)).toHaveAccessibleName(t.nav.messages)
          // The page does not move sideways, and the bubble keeps its corner with a window open.
          expect(await page.evaluate((width) => document.documentElement.scrollWidth <= width, size.width)).toBe(true)
          await expectCorner(page, lang)
        })

        test('four chats make three windows and one head, and nothing overlaps the bubble', async ({ people }) => {
          test.slow()
          const [ann, ...friends] = await people(`cb-four${size.width}`, 5)
          const page = ann.page
          await page.goto('/people')
          await expect(bubbleOf(page)).toBeVisible({ timeout: 30_000 })
          for (const friend of friends) await say(friend, ann, `hi from ${friend.handle}`)
          await expect(bubbleOf(page)).toHaveAccessibleName(t.dock.bubble.openUnread_other.replace('{{count}}', '4'))
          await expect(navMessages(page)).toHaveAccessibleName(t.nav.messagesBadge_other.replace('{{label}}', t.nav.messages).replace('{{count}}', '4'))

          for (const friend of friends) await openChatFromBubble(page, friend)
          // The fourth chat collapses the oldest into a head: three windows and one head.
          const windows = page.locator('[data-slot="dock-window"]')
          const heads = page.locator('[data-slot="chat-head"]')
          await expect(windows).toHaveCount(3)
          await expect(heads).toHaveCount(1)
          await expect(heads.first()).toHaveAccessibleName(t.dock.head.replace('{{name}}', isolate(friends[0]!.name)))
          // The newest chat holds the focus; the rest of the page is untouched.
          await expect(page.getByRole('dialog', { name: friends[3]!.name }).getByRole('combobox', { name: t.chat.composer.label })).toBeFocused()

          // No overlap among the bubble, the three windows and the head, and all of them stay on the screen.
          const view = page.viewportSize()!
          const bubbleBox = await boxOf(bubbleOf(page))
          const boxes: Box[] = [bubbleBox, await boxOf(heads.first())]
          for (let i = 0; i < 3; i++) boxes.push(await boxOf(windows.nth(i)))
          for (const box of boxes) {
            expect(box.x).toBeGreaterThanOrEqual(0)
            expect(box.y).toBeGreaterThanOrEqual(0)
            expect(box.x + box.width).toBeLessThanOrEqual(view.width)
            expect(box.y + box.height).toBeLessThanOrEqual(view.height)
          }
          for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) expect(apart(boxes[i]!, boxes[j]!), `box ${i} and box ${j} overlap`).toBe(true)
          }
          // The head stands above the bubble; the windows stand at the bubble's inline-start.
          expect(boxes[1]!.y + boxes[1]!.height).toBeLessThanOrEqual(bubbleBox.y)
          for (const box of boxes.slice(2)) {
            if (lang === 'he') expect(box.x).toBeGreaterThanOrEqual(bubbleBox.x + bubbleBox.width)
            else expect(box.x + box.width).toBeLessThanOrEqual(bubbleBox.x)
          }
          await expectCorner(page, lang)
        })
      })
    }

    test('Escape closes the panel and returns the focus to the bubble; the bubble toggles it', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('cb-escape', 2)
      const page = ann.page
      await say(bo, ann, 'a row to show')
      await page.goto('/people')
      const bubble = bubbleOf(page)
      await expect(bubble).toBeVisible({ timeout: 30_000 })
      await expect(bubble).toHaveAccessibleName(t.dock.bubble.openUnread_one.replace('{{count}}', '1'))
      const panel = panelOf(page)

      await bubble.click()
      await expect(panel).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      await expect(bubble).toBeFocused()
      await expect(bubble).toHaveAttribute('aria-expanded', 'false')

      // From the keyboard: Enter opens it and Escape closes it again; a second click on the bubble closes it too.
      await page.keyboard.press('Enter')
      await expect(panel).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      await expect(bubble).toBeFocused()
      await bubble.click()
      await expect(panel).toBeVisible()
      await bubble.click()
      await expect(panel).toHaveCount(0)
    })

    test('the bubble is hidden on the chat pages and below 1120 px', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('cb-hidden', 2)
      const page = ann.page
      const dock = page.locator('[data-slot="chat-dock"]')
      await page.goto('/people')
      await expect(bubbleOf(page)).toBeVisible({ timeout: 30_000 })

      // 1120 px has it, 1119 px does not (the Messages item of the bar stays the way in), and 1120 px has it back.
      await page.setViewportSize({ width: 1119, height: 700 })
      await expect(bubbleOf(page)).toHaveCount(0)
      await expect(dock).toHaveCount(0)
      await expect(page.getByRole('link', { name: t.nav.messages })).toBeVisible()
      await page.setViewportSize({ width: 1120, height: 700 })
      await expect(bubbleOf(page)).toBeVisible()

      // The chat pages show the chats themselves.
      await page.goto('/messages')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForLoadState('networkidle')
      await expect(bubbleOf(page)).toHaveCount(0)
      await expect(dock).toHaveCount(0)
      await page.goto(`/messages/to/${bo.handle}`)
      await expect(page.getByRole('combobox', { name: t.chat.composer.label })).toBeVisible()
      await expect(bubbleOf(page)).toHaveCount(0)
      await expect(dock).toHaveCount(0)
      // Back on another page it returns.
      await page.goto('/people')
      await expect(bubbleOf(page)).toBeVisible({ timeout: 20_000 })
    })
  })
}
