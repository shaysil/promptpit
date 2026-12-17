// Reactions on a post (UX-spec §8, task UX.10), in a real browser, phone and desktop, English and Hebrew: a tap likes; a 600 ms hold
// opens the picker and never likes; choosing and replacing a reaction with its live view for the author; the keyboard path; the
// likers dialog with its tabs; the author's alert. Every test makes its own people (see `people` in fixtures.ts).
import type { Locator, Page } from '@playwright/test'
import { REACTION_GLYPH, type Reaction } from '../../shared/rules/reactions.ts'
import { LANGS, noSidewaysScroll, type Strings } from './chat-helpers.ts'
import { expect, test, type Person } from './fixtures.ts'

const HOLD_MS = 600

const card = (page: Page, caption: string) => page.locator('[data-slot="post-card"]').filter({ hasText: caption })
/** The Like button of a card, whatever its label is now ("Like", "Fire", ...). */
const likeButton = (cardLocator: Locator) => cardLocator.locator('button[aria-keyshortcuts="ArrowUp"]')
/** The counts row's likers line: the heart circle, or the stack of reactions. */
const countsButton = (cardLocator: Locator) => cardLocator.locator('button:has([data-slot="likers-heart"], [data-slot="reaction-stack"])')
const stack = (cardLocator: Locator) => cardLocator.locator('[data-slot="reaction-stack"] [data-reaction]')
const picker = (page: Page, t: Strings) => page.getByRole('menu', { name: t.reactions.pickerLabel })

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
type Plural = Record<string, string | Record<string, string>>
const plural = (lang: string, base: Plural, key: string, count: number) =>
  (base[`${key}_${new Intl.PluralRules(lang).select(count)}`] as string).replace('{{count}}', String(count))

/**
 * The counts line's accessible name for `count` people: "1 reaction" while the person is not loaded, or the named form
 * ("Pat x reacted to this", "Pat x and 1 other like this"). The bidi isolates are taken out first.
 */
function countName(lang: string, t: Strings, kind: 'likes' | 'reactions', count: number): RegExp {
  const named = (kind === 'likes' ? t.postCard.likers : t.postCard.reactors) as unknown as Plural
  const template = count === 1 ? (named.solo as string) : plural(lang, named, 'others', count - 1)
  const withName = escapeRe(template).replace(escapeRe('{{name}}'), '.+')
  const counted = escapeRe(plural(lang, t.postCard as unknown as Plural, kind, count))
  return new RegExp(`^(${counted}|${withName})$`)
}
async function expectCount(line: Locator, lang: string, t: Strings, kind: 'likes' | 'reactions', count: number) {
  await expect.poll(async () => ((await line.getAttribute('aria-label')) ?? '').replace(/[⁨⁩]/g, '')).toMatch(countName(lang, t, kind, count))
}

/**
 * Press and hold on `target` for 600 ms, then let go. The phone project sends real touch events through the DevTools protocol
 * (`Input.dispatchTouchEvent`: a finger down, still, then up); the desktop project holds the mouse button.
 */
async function hold(page: Page, target: Locator, phone: boolean) {
  await target.scrollIntoViewIfNeeded()
  const box = (await target.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  if (phone) {
    const cdp = await page.context().newCDPSession(page)
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await page.waitForTimeout(HOLD_MS)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
      await cdp.detach()
    }
    return
  }
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.waitForTimeout(HOLD_MS)
  await page.mouse.up()
}

/** A post by `author` that is open (`/p/<id>`) for each of the given people. */
async function openPost(author: Person, readers: Person[], caption: string): Promise<string> {
  const created = await author.api.post('/api/data/posts', { data: { type: 'text', caption } })
  expect(created.ok()).toBe(true)
  const id: string = (await created.json()).data.id
  for (const person of [author, ...readers]) {
    await person.page.goto(`/p/${id}`)
    // The first load may wait for the dev server to compile.
    await expect(card(person.page, caption)).toBeVisible({ timeout: 30_000 })
  }
  return id
}

const react = async (person: Person, postId: string, reaction: Reaction) =>
  expect((await person.api.put(`/api/data/posts/${postId}/like`, { data: { reaction } })).ok()).toBe(true)

for (const [lang, t] of LANGS) {
  test.describe(`reactions (${lang})`, () => {
    test.use({ lang })

    test('a tap likes and a second tap takes it back; a hold opens the picker and does not like; choosing and replacing show live', async ({ people }, testInfo) => {
      test.slow()
      const phone = testInfo.project.name === 'phone'
      const [ann, bo] = await people('rx-flow', 2)
      const caption = `Reactions flow ${ann.handle}`
      await openPost(ann, [bo], caption)
      const mine = card(bo.page, caption)
      const theirs = card(ann.page, caption)
      const like = likeButton(mine)

      // A tap likes: count 1 at once, and the author's open card counts it with no reload.
      await expect(like).toHaveAttribute('aria-pressed', 'false')
      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'true')
      await expect(like).toHaveAccessibleName(t.postCard.like)
      await expectCount(countsButton(mine), lang, t, 'likes', 1)
      await expectCount(countsButton(theirs), lang, t, 'likes', 1)
      expect(await stack(theirs).count()).toBe(0)
      // A tap on a pressed Like takes it back, for the author too.
      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'false')
      await expect(countsButton(mine)).toHaveCount(0)
      await expect(countsButton(theirs)).toHaveCount(0)

      // A hold opens the picker and does not like.
      await hold(bo.page, like, phone)
      const menu = picker(bo.page, t)
      await expect(menu).toBeVisible()
      await expect(like).toHaveAttribute('aria-pressed', 'false')
      await expect(countsButton(mine)).toHaveCount(0)
      // The picker stays on the screen (it is aligned to the Like button's inline-start edge), whatever the language.
      const viewport = bo.page.viewportSize()!
      const frame = (await menu.boundingBox())!
      expect(frame.x).toBeGreaterThanOrEqual(0)
      expect(frame.x + frame.width).toBeLessThanOrEqual(viewport.width)
      expect(await noSidewaysScroll(bo.page)).toBe(true)

      // Fire: the Like button says Fire, the stack shows it, and the author sees both (count 1).
      await menu.getByRole('menuitemradio', { name: t.reactions.name.fire }).click()
      await expect(menu).toBeHidden()
      await expect(like).toHaveAttribute('aria-pressed', 'true')
      await expect(like).toHaveAccessibleName(t.reactions.name.fire)
      await expect(stack(mine)).toHaveAttribute('data-reaction', 'fire')
      await expect(stack(theirs)).toHaveAttribute('data-reaction', 'fire')
      await expectCount(countsButton(mine), lang, t, 'reactions', 1)
      await expectCount(countsButton(theirs), lang, t, 'reactions', 1)

      // Replace fire with wow: the label and the stack change, the count stays 1, and the picker marks the current one.
      await hold(bo.page, like, phone)
      await expect(menu).toBeVisible()
      await expect(menu.getByRole('menuitemradio', { name: t.reactions.name.fire })).toHaveAttribute('aria-checked', 'true')
      await menu.getByRole('menuitemradio', { name: t.reactions.name.wow }).click()
      await expect(like).toHaveAccessibleName(t.reactions.name.wow)
      await expect(stack(mine)).toHaveAttribute('data-reaction', 'wow')
      await expect(stack(theirs)).toHaveAttribute('data-reaction', 'wow')
      await expect(stack(theirs)).toHaveCount(1)
      await expectCount(countsButton(mine), lang, t, 'reactions', 1)
      await expectCount(countsButton(theirs), lang, t, 'reactions', 1)
      expect(await noSidewaysScroll(bo.page)).toBe(true)
      expect(await noSidewaysScroll(ann.page)).toBe(true)
    })

    test('the keyboard opens the picker with ArrowUp or Shift+F10, moves by visual direction, chooses, and gives the focus back', async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('rx-keys', 2)
      const caption = `Reactions keys ${ann.handle}`
      await openPost(ann, [bo], caption)
      const like = likeButton(card(bo.page, caption))
      const menu = picker(bo.page, t)

      // The button names its shortcut and reads the hint.
      await expect(like).toHaveAttribute('aria-keyshortcuts', 'ArrowUp')
      await expect(like).toHaveAccessibleDescription(t.reactions.hint)
      await like.focus()
      await bo.page.keyboard.press('ArrowUp')
      await expect(menu).toBeVisible()
      await expect(menu.getByRole('menuitemradio', { name: t.reactions.name.like })).toBeFocused()
      // Escape closes it and returns the focus to Like.
      await bo.page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
      await expect(like).toBeFocused()
      // The keyboard's context-menu path opens it too.
      await bo.page.keyboard.press('Shift+F10')
      await expect(menu).toBeVisible()
      await bo.page.keyboard.press('Escape')
      await expect(menu).toBeHidden()

      // Left and Right move by what is seen: from Like (at the inline-start) to the next one, then Enter chooses it.
      await bo.page.keyboard.press('ArrowUp')
      await expect(menu.getByRole('menuitemradio', { name: t.reactions.name.like })).toBeFocused()
      await bo.page.keyboard.press(lang === 'he' ? 'ArrowLeft' : 'ArrowRight')
      await expect(menu.getByRole('menuitemradio', { name: t.reactions.name.laugh })).toBeFocused()
      await bo.page.keyboard.press('Enter')
      await expect(menu).toBeHidden()
      await expect(like).toBeFocused()
      await expect(like).toHaveAccessibleName(t.reactions.name.laugh)
      await expect(like).toHaveAttribute('aria-pressed', 'true')
      // The author sees it live.
      await expect(stack(card(ann.page, caption))).toHaveAttribute('data-reaction', 'laugh')
    })

    test('the likers dialog shows the stack in order, tabs with counts, and each person with their reaction', async ({ people }) => {
      test.slow()
      const [ann, bo, cy] = await people('rx-likers', 3)
      const caption = `Reactions likers ${ann.handle}`
      const id = await openPost(ann, [], caption)
      await react(bo, id, 'fire')
      await react(cy, id, 'like')
      const mine = card(ann.page, caption)
      // The author's open card shows both, live, in the set's order (a tie goes to the earlier one: Like, then Fire).
      await expect.poll(() => stack(mine).evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-reaction')))).toEqual(['like', 'fire'])
      await expectCount(countsButton(mine), lang, t, 'reactions', 2)

      await countsButton(mine).click()
      const dialog = ann.page.getByRole('dialog', { name: t.likers.title })
      await expect(dialog).toBeVisible()
      const tabs = dialog.getByRole('tablist', { name: t.likers.tabs })
      await expect(tabs.getByRole('tab')).toHaveCount(3)
      await expect(tabs.getByRole('tab', { name: new RegExp(`${escapeRe(t.likers.all)}\\s*2`) })).toHaveAttribute('aria-selected', 'true')
      await expect(tabs.getByRole('tab', { name: new RegExp(`${escapeRe(t.reactions.name.like)}\\s*1`) })).toBeVisible()
      const fireTab = tabs.getByRole('tab', { name: new RegExp(`${escapeRe(t.reactions.name.fire)}\\s*1`) })
      await expect(fireTab).toBeVisible()
      // Each person is named with their reaction.
      const person = (who: Person) => dialog.getByRole('link', { name: who.name })
      await expect(dialog.getByRole('listitem')).toHaveCount(2)
      await expect(person(bo)).toHaveAccessibleDescription(t.likers.reactedWith.replace('{{name}}', t.reactions.name.fire))
      await expect(person(cy)).toHaveAccessibleDescription(t.likers.reactedWith.replace('{{name}}', t.reactions.name.like))
      // The Fire tab keeps only Bo.
      await fireTab.click()
      await expect(person(bo)).toBeVisible()
      await expect(person(cy)).toHaveCount(0)
      expect(await noSidewaysScroll(ann.page)).toBe(true)
    })

    test("the author's alert says who reacted with the glyph, and a replaced reaction adds no second alert", async ({ people }) => {
      test.slow()
      const [ann, bo] = await people('rx-alert', 2)
      const id = await openPost(ann, [], `Reactions alert ${ann.handle}`)
      await react(bo, id, 'fire')
      const list = ann.page.getByRole('list', { name: t.alerts.new })
      // The glyph is aria-hidden and the reaction's name is read in its place, with spaces and bidi isolates around it.
      const mark = '[\\s\u2068\u2069]*'
      const reacted = (name: string) =>
        new RegExp(escapeRe(t.alerts.reaction.single).replace(escapeRe('{{a}}'), `${mark}${escapeRe(bo.name)}${mark}`).replace(escapeRe('{{glyph}}'), `${mark}${escapeRe(name)}${mark}`))
      const reactions = list.getByRole('link').filter({ hasText: bo.name }).filter({ hasText: new RegExp(Object.values(REACTION_GLYPH).join('|')) })
      await ann.page.goto('/alerts')
      // The link is named by the reaction's name; the eyes see its glyph.
      await expect(list.getByRole('link', { name: reacted(t.reactions.name.fire) })).toContainText(REACTION_GLYPH.fire, { timeout: 20_000 })
      await expect(reactions).toHaveCount(1)

      // Bo replaces Fire with Wow: still one alert (the group keeps its place), and it now shows the new glyph.
      await react(bo, id, 'wow')
      await ann.page.reload()
      await expect(list.getByRole('link', { name: reacted(t.reactions.name.wow) })).toContainText(REACTION_GLYPH.wow, { timeout: 20_000 })
      await expect(list.getByRole('link', { name: reacted(t.reactions.name.fire) })).toHaveCount(0)
      await expect(reactions).toHaveCount(1)
      expect(await noSidewaysScroll(ann.page)).toBe(true)
    })
  })
}
