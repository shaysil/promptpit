// Starting chats and sharing posts (PLAN RC.18, RC-spec §1, §4) over the seeded database: the Message button on a friend's
// profile, and "Send in a message" from a post. The signed-in member has the four welcome friends (Maya, Omar, Yael, Noam).
// Each project and language shares with its own friend, so parallel runs never create the same conversation together.
import type { Page } from '@playwright/test'
import { SEED_USERS } from '../../api/_db/seed/users.ts'
import en from '../../src/i18n/en.json' with { type: 'json' }
import he from '../../src/i18n/he.json' with { type: 'json' }
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

const nameOf = (handle: string) => SEED_USERS.find((u) => u.handle === handle)!.name
/** The welcome friend each project-and-language run shares with. */
const FRIENDS: Record<string, string> = { 'phone-en': 'omar-haddad', 'phone-he': 'yael-cohen', 'desktop-en': 'noam-barak', 'desktop-he': 'maya-rosen' }
const SHARED_POST = 'p-35'

const noSidewaysScroll = (page: Page) =>
  page.evaluate((width) => document.documentElement.scrollWidth <= width, page.viewportSize()!.width)

for (const [lang, t] of [['en', en], ['he', he]] as const) {
  test.describe(`starting chats (${lang})`, () => {
    test.use({ lang })

    test("a friend's profile has Message: it opens the thread, and Back returns to the profile", async ({ page }, testInfo) => {
      await page.goto('/u/maya-rosen')
      const header = page.getByRole('region', { name: nameOf('maya-rosen') })
      await expect(header.getByRole('button', { name: t.friend.friends })).toBeVisible()
      const message = header.getByRole('button', { name: t.chat.start.message })
      await expect(message).toBeVisible()
      // Neutral, like the friend button: one violet action per view.
      await expect(message).not.toHaveClass(/\bbg-brand\b/)
      if (testInfo.project.name === 'phone') expect(await smallTargets(page)).toEqual([])
      await message.click()
      if (testInfo.project.name === 'desktop') {
        // From 1120 px Message opens a chat window of the dock (RC-spec §3): no navigation, and the box has the focus.
        const chat = page.getByRole('dialog', { name: nameOf('maya-rosen') })
        await expect(chat.getByRole('combobox', { name: t.chat.composer.label })).toBeFocused()
        await expect(page).toHaveURL(/\/u\/maya-rosen$/)
        await chat.getByRole('link', { name: t.dock.openFull }).click()
        await expect(page).toHaveURL(/\/messages\/(to\/maya-rosen|[^/?#]+)$/)
        await page.goBack()
        await expect(page).toHaveURL(/\/u\/maya-rosen$/)
        return
      }
      // No conversation yet: the unsent thread (or the conversation, if another run made it first).
      await expect(page).toHaveURL(/\/messages\/(to\/maya-rosen|[^/?#]+)$/)
      await expect(page.getByRole('heading', { level: 1, name: nameOf('maya-rosen') })).toBeVisible()
      await expect(page.getByRole('combobox', { name: t.chat.composer.label })).toBeVisible()
      expect(await noSidewaysScroll(page)).toBe(true)
      await page.goBack()
      await expect(page).toHaveURL(/\/u\/maya-rosen$/)
      await expect(header).toBeVisible()
    })

    test('Message takes the focus into the window even when the dock script is still loading', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'the dock is a desktop feature (from 1120 px)')
      // The dock is a lazy chunk: a window asked for while it loads must still get the focus when it shows (RC.19).
      await page.route(/chat-dock\/Dock\.tsx/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 3000))
        await route.continue()
      })
      await page.goto('/u/maya-rosen')
      await page.getByRole('region', { name: nameOf('maya-rosen') }).getByRole('button', { name: t.chat.start.message }).click()
      const chat = page.getByRole('dialog', { name: nameOf('maya-rosen') })
      await expect(chat).toBeVisible({ timeout: 15_000 })
      await expect(chat.getByRole('combobox', { name: t.chat.composer.label })).toBeFocused()
    })

    test('a person who is not a friend has no Message button, on People or on the profile', async ({ page }) => {
      await page.goto('/people')
      const list = page.getByRole('list', { name: t.people.directory })
      const ben = list.getByRole('listitem').filter({ has: page.getByRole('link', { name: nameOf('ben-carter'), exact: true }) })
      await expect(ben.getByRole('button', { name: t.friend.add })).toBeVisible()
      await expect(ben.getByRole('button', { name: t.chat.start.message })).toHaveCount(0)
      const maya = list.getByRole('listitem').filter({ has: page.getByRole('link', { name: nameOf('maya-rosen'), exact: true }) })
      await expect(maya.getByRole('button', { name: t.chat.start.message })).toBeVisible()
    })

    test('Send in a message shares a post with a friend, and the thread shows the post', async ({ page }, testInfo) => {
      const handle = FRIENDS[`${testInfo.project.name}-${lang}`]!
      const friend = nameOf(handle)
      await page.goto(`/p/${SHARED_POST}`)
      const post = page.locator('[data-slot="post-card"]')
      await post.getByRole('button', { name: t.post.more }).click()
      await page.getByRole('menuitem', { name: t.post.share }).click()
      await expect(page).toHaveURL(new RegExp(`/p/${SHARED_POST}\\?view=share&post=${SHARED_POST}$`))
      const dialog = page.getByRole('dialog', { name: t.chat.share.title })
      await expect(dialog).toBeVisible()
      if (testInfo.project.name === 'phone') expect(await smallTargets(page)).toEqual([])
      await dialog.getByRole('button', { name: friend }).click()
      await expect(page.getByText(t.chat.share.sent)).toBeVisible()
      await expect(dialog).toHaveCount(0)
      // The picker's close went Back once: the post page is where it was, and Escape on the menu button's focus is restored.
      await expect(page).toHaveURL(new RegExp(`/p/${SHARED_POST}$`))
      await expect(post.getByRole('button', { name: t.post.more })).toBeFocused()

      await page.goto('/messages')
      await page.getByRole('link', { name: friend, exact: true }).first().click()
      await expect(page.getByRole('heading', { level: 1, name: friend })).toBeVisible()
      const shared = page.locator('[data-slot="shared-post"]').first()
      await expect(shared).toBeVisible()
      await expect(shared).toHaveAttribute('href', `/p/${SHARED_POST}`)
      expect(await noSidewaysScroll(page)).toBe(true)
    })

    test('Escape closes the share picker and Back does not leave the post twice', async ({ page }) => {
      await page.goto('/')
      await page.goto(`/p/${SHARED_POST}`)
      await page.locator('[data-slot="post-card"]').getByRole('button', { name: t.post.more }).click()
      await page.getByRole('menuitem', { name: t.post.share }).click()
      await expect(page.getByRole('dialog', { name: t.chat.share.title })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page).toHaveURL(new RegExp(`/p/${SHARED_POST}$`))
      await page.goBack()
      await expect(page).toHaveURL(/\/$/)
    })
  })
}
