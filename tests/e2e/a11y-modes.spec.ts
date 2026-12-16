// Accessibility modes (SPEC §10.1, WCAG 2.2 AA): reflow at 320 px (1.4.10), text spacing that does not clip (1.4.12), 200 %
// zoom (1.4.4), reduced motion (2.3.3, SPEC §7.3), a visible, unobscured focus ring on every control Tab reaches (2.4.7,
// 2.4.11), and Escape with the focus back on the trigger for every dialog and popover (SPEC §10.1). Key screens only: a11y-screens.spec.ts has them all.
import type { Locator, Page } from '@playwright/test'
import { settle } from './a11y-helpers.ts'
import { MEMBER_SCREENS, PEOPLE_SCREENS, STRINGS, type Ctx } from './a11y-screens.ts'
import { expect, test } from './fixtures.ts'

const KEY = [
  'feed',
  'composer prompt',
  'composer code with the listing switch on',
  'post market panel, reviews tab',
  'market',
  'market no results',
  'people',
  'profile of someone else',
  'alerts',
  'settings',
  'likers dialog',
  'not found',
]
const keyScreens = MEMBER_SCREENS.filter((s) => KEY.includes(s.name))
expect(keyScreens.length, 'every key screen exists').toBe(KEY.length)
const chatScreens = PEOPLE_SCREENS.filter((s) => ['thread, group', 'messages list'].includes(s.name))

const ctxOf = (page: Page, lang: 'en' | 'he', testInfo: Ctx['testInfo'], people: Ctx['people']): Ctx => ({
  page,
  t: STRINGS[lang],
  lang,
  theme: 'light',
  spec: 'm',
  project: testInfo.project.name as 'phone' | 'desktop',
  testInfo,
  people,
})

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

/** Marks what is already cut before a test changes the text (a data attribute, not an index: the DOM may change). */
const markClipped = (page: Page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>('body *')) if (el.scrollHeight > el.clientHeight + 2) el.setAttribute('data-pre-clipped', '')
  })

/**
 * Text that a box cuts off (overflow hidden or clip) and that is drawn. Not counted: the screen-reader-only text, previews cut
 * on purpose (line-clamp, the code card), and with `onlyNew` what `markClipped` marked.
 */
const clippedText = (page: Page, { onlyNew = false }: { onlyNew?: boolean } = {}) =>
  page.evaluate((skipMarked) => {
    return Array.from(document.querySelectorAll<HTMLElement>('body *')).flatMap((el) => {
      const style = getComputedStyle(el)
      const clips = ['hidden', 'clip'].includes(style.overflowY)
      const text = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())
      // Cut on purpose, whole on the post or profile page: line-clamp previews, the code card, and one-line names with an ellipsis.
      const clamped = (style.getPropertyValue('-webkit-line-clamp') || 'none') !== 'none' || el.tagName === 'CODE' || style.textOverflow === 'ellipsis'
      if (!clips || !text || clamped || el.clientHeight <= 1 || el.clientWidth <= 1) return []
      if (skipMarked && el.hasAttribute('data-pre-clipped')) return []
      return el.scrollHeight > el.clientHeight + 2 ? [`${el.tagName.toLowerCase()}.${el.className.toString().slice(0, 60)} "${el.textContent?.trim().slice(0, 30)}"`] : []
    })
  }, onlyNew)

/** Tabs through the page: every control shows a ring that goes away with the focus, and is not entirely hidden (WCAG 2.4.7, 2.4.11). */
async function tabThrough(shown: Page, name: string, bad: string[]) {
  await shown.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const seen = new Set<string>()
  for (let i = 0; i < 45; i++) {
    await shown.keyboard.press('Tab')
    const info = await shown.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return null
      // The ring is what changes when the control loses the focus: its outline or shadow (or its named wrapper's: a label, a switch track).
      const wrapper = el.closest('label, [data-slot="switch"], [role="switch"]')
      const sig = () =>
        [el, wrapper].map((e) => {
          if (!e) return ''
          const s = getComputedStyle(e)
          return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow].join('|')
        })
      const focused = sig()
      el.blur()
      const plain = sig()
      el.focus({ preventScroll: true })
      const ring = focused.some((f, i) => f !== plain[i] && f !== '' && !/^none\|0px\|[^|]*\|none$/.test(f))
      const rect = el.getBoundingClientRect()
      // WCAG 2.4.11: the control must not be entirely hidden. Five points of its box (clipped to the screen); all covered = hidden.
      const root = el.closest('label, [data-slot="switch"], [role="switch"]') ?? el
      const left = Math.max(rect.left, 0)
      const right = Math.min(rect.right, innerWidth - 1)
      const topEdge = Math.max(rect.top, 0)
      const bottom = Math.min(rect.bottom, innerHeight - 1)
      const points = [
        [(left + right) / 2, (topEdge + bottom) / 2],
        [left + 2, topEdge + 2],
        [right - 2, topEdge + 2],
        [left + 2, bottom - 2],
        [right - 2, bottom - 2],
      ] as const
      const tops = points.map(([x, y]) => document.elementFromPoint(x, y))
      const top = tops[0]
      const covered = tops.every((t) => !!t && !root.contains(t) && !t.contains(root))
      const name = `${el.tagName.toLowerCase()}[${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? ''}]`
      return { key: `${name}@${Math.round(rect.top)}`, name, ring, covered, hiddenBox: rect.width === 0 || rect.height === 0, cover: top?.tagName.toLowerCase() + '.' + String(top?.className).slice(0, 40) }
    })
    if (!info) continue
    if (seen.has(info.key)) break
    seen.add(info.key)
    if (!info.ring) bad.push(`${name}: no focus ring on ${info.name}`)
    if (info.covered) bad.push(`${name}: ${info.name} is covered by ${info.cover}`)
  }
  expect(seen.size, `${name}: Tab reaches something`).toBeGreaterThan(2)
}

for (const lang of ['en', 'he'] as const) {
  test.describe(`modes (${lang})`, () => {
    test.use({ lang })

    test('reflow: no sideways scroll at 320 px', async ({ page, people }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone', 'the phone project')
      test.slow()
      await page.setViewportSize({ width: 320, height: 640 })
      const bad: string[] = []
      for (const screen of keyScreens) {
        const shown = await screen.open(ctxOf(page, lang, testInfo, people))
        await settle(shown)
        const over = await sideways(shown)
        if (over > 0) bad.push(`${screen.name}: ${over} px wider than the screen`)
      }
      expect(bad).toEqual([])
    })

    test('reflow of the chat at 320 px', async ({ people }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone', 'the phone project')
      test.slow()
      const bad: string[] = []
      for (const screen of chatScreens) {
        // Each made person's context has the project's viewport; shrink it before the screen opens.
        const shown = await screen.open({
          ...ctxOf(undefined as unknown as Page, lang, testInfo, async (tag, count) => {
            const made = await people(tag, count)
            await Promise.all(made.map((p) => p.page.setViewportSize({ width: 320, height: 640 })))
            return made
          }),
        })
        await settle(shown)
        const over = await sideways(shown)
        if (over > 0) bad.push(`${screen.name}: ${over} px wider than the screen`)
      }
      expect(bad).toEqual([])
    })

    test('zoom 200 %: nothing scrolls sideways and the screens still show their heading', async ({ page, people }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'the desktop project: 1280 px at 200 % is 640 px')
      test.slow()
      await page.setViewportSize({ width: 640, height: 400 })
      const bad: string[] = []
      for (const screen of keyScreens) {
        const shown = await screen.open(ctxOf(page, lang, testInfo, people))
        await settle(shown)
        const over = await sideways(shown)
        if (over > 0) bad.push(`${screen.name}: ${over} px wider than the screen`)
        if (!(await shown.getByRole('heading', { level: 1 }).or(shown.getByRole('dialog')).first().isVisible())) bad.push(`${screen.name}: no heading or dialog shown`)
        for (const c of await clippedText(shown)) bad.push(`${screen.name}: clipped ${c}`)
      }
      expect(bad).toEqual([])
    })

    test('text spacing override clips no text', async ({ page, people }, testInfo) => {
      test.slow()
      const bad: string[] = []
      for (const screen of keyScreens) {
        const shown = await screen.open(ctxOf(page, lang, testInfo, people))
        await settle(shown)
        await markClipped(shown)
        // WCAG 1.4.12: line height 1.5, paragraph spacing 2, letter spacing 0.12, word spacing 0.16 (times the font size).
        await shown.addStyleTag({
          content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important } p { margin-bottom: 2em !important }',
        })
        await settle(shown)
        const over = await sideways(shown)
        if (over > 0) bad.push(`${screen.name}: ${over} px wider than the screen`)
        const clipped = await clippedText(shown, { onlyNew: true })
        for (const c of clipped) bad.push(`${screen.name}: clipped ${c}`)
      }
      expect(bad).toEqual([])
    })

    test('focus: every control Tab reaches has a visible ring and is not covered', async ({ page, people }, testInfo) => {
      test.slow()
      const bad: string[] = []
      for (const screen of keyScreens.filter((s) => !['not found', 'likers dialog'].includes(s.name))) {
        const shown = await screen.open(ctxOf(page, lang, testInfo, people))
        await settle(shown)
        await tabThrough(shown, screen.name, bad)
      }
      expect(bad).toEqual([])
    })

    test('focus: with a chat window open in the dock nothing is hidden behind it', async ({ people }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'the dock is from 1120 px')
      test.slow()
      const [ann, bo] = await people('a11y-m-dk', 2)
      await ann!.page.goto(`/u/${bo!.handle}`)
      await ann!.page.getByRole('main').getByRole('button', { name: STRINGS[lang].chat.start.message }).click()
      await expect(ann!.page.getByRole('dialog', { name: bo!.name })).toBeVisible()
      await ann!.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      const bad: string[] = []
      await tabThrough(ann!.page, 'profile with a dock window', bad)
      expect(bad).toEqual([])
    })
  })
}

// Long names (UX.9): a very long Hebrew name in an alert and in the likers row shows whole at 390 px (it wraps; nothing is cut).
const LONG_HE = 'אברהם־יצחק בן־ציון מנחם־מנדל שלמה־זלמן אלכסנדר־זיסקינד ממשפחת הכהן־גרוסמן'
for (const lang of ['en', 'he'] as const) {
  test.describe(`long names (${lang})`, () => {
    test.use({ lang })
    test('a long name wraps in the alert and in the likers row at 390 px', async ({ people }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone', 'the phone project (390 px)')
      test.slow()
      const t = STRINGS[lang]
      const [ann, bo] = await people('a11y-m-ln', 2)
      const renamed = await ann!.api.post('/api/data/me/onboarding', { data: { handle: ann!.handle, displayName: LONG_HE } })
      expect(renamed.ok(), await renamed.text()).toBe(true)
      const created = await bo!.api.post('/api/data/posts', { data: { type: 'text', caption: `Long ${bo!.handle}` } })
      const id: string = (await created.json()).data.id
      expect((await ann!.api.put(`/api/data/posts/${id}/like`, { data: {} })).ok()).toBe(true)
      const cut = (page: Page, scope: string) =>
        page.locator(scope).evaluate((root) =>
          Array.from(root.querySelectorAll<HTMLElement>('a, p, span, div'))
            .filter((el) => el.clientWidth > 0 && el.textContent?.includes('אברהם') && el.children.length === 0 && el.scrollWidth > el.clientWidth + 1)
            .map((el) => `${el.tagName.toLowerCase()} "${el.textContent?.slice(0, 20)}"`),
        )
      await bo!.page.goto('/alerts')
      await expect(bo!.page.locator('main li').first()).toBeVisible()
      await expect(bo!.page.getByRole('link', { name: /אברהם/ }).first()).toBeVisible()
      expect(await sideways(bo!.page)).toBeLessThanOrEqual(0)
      expect(await cut(bo!.page, 'main')).toEqual([])
      await bo!.page.goto(`/p/${id}?view=likers&post=${id}`)
      const dialog = bo!.page.getByRole('dialog', { name: t.likers.title })
      await expect(dialog.getByText(/אברהם/).first()).toBeVisible()
      await settle(bo!.page)
      expect(await cut(bo!.page, '[role="dialog"]')).toEqual([])
      expect(await sideways(bo!.page)).toBeLessThanOrEqual(0)
    })
  })
}

// Reduced motion: the overlays only fade (SPEC §7.3, index.css), and nothing animates without end.
test.describe('reduced motion', () => {
  const watch = (page: Page) =>
    page.addInitScript(() => {
      const seen: string[] = []
      ;(window as unknown as { __motion: string[] }).__motion = seen
      document.addEventListener(
        'transitionrun',
        (e) => {
          const t = e as TransitionEvent
          if (['transform', 'translate', 'scale', 'rotate'].includes(t.propertyName)) seen.push(`transition ${t.propertyName} on ${(e.target as Element).tagName}.${String((e.target as Element).className).slice(0, 50)}`)
        },
        true,
      )
      document.addEventListener(
        'animationstart',
        (e) => {
          const a = e as AnimationEvent
          const target = e.target as Element
          const anim = target.getAnimations().find((x) => (x as CSSAnimation).animationName === a.animationName)
          // The enter keyframes always name transform; under reduced motion their values are the identity, which is no move.
          const identity = (value: unknown) => {
            if (value === undefined || value === 'none' || value === 'normal' || value === '') return true
            try {
              return new DOMMatrix(String(value)).isIdentity
            } catch {
              return false
            }
          }
          const frames = (anim?.effect as KeyframeEffect | undefined)?.getKeyframes() ?? []
          const moves = frames.some((k) => ['transform', 'translate', 'scale', 'rotate'].some((p) => !identity((k as Record<string, unknown>)[p])))
          const endless = anim?.effect?.getComputedTiming().iterations === Infinity
          if (moves || endless) seen.push(`animation ${a.animationName} (${moves ? 'moves' : 'endless'}) on ${target.tagName}.${String(target.className).slice(0, 50)}`)
        },
        true,
      )
    })
  const motion = (page: Page) => page.evaluate(() => (window as unknown as { __motion: string[] }).__motion)

  for (const lang of ['en', 'he'] as const) {
    test.describe(lang, () => {
      test.use({ lang })
      test.beforeEach(async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await watch(page)
      })

      test(`key screens and their overlays do not move (${lang})`, async ({ page, people }, testInfo) => {
        test.slow()
        const bad: string[] = []
        const names = [...KEY, 'post reaction picker open', 'code viewer', 'feed filter menu open', 'market sort menu open']
        const all = MEMBER_SCREENS.filter((s) => names.includes(s.name))
        for (const screen of all) {
          await page.goto('about:blank')
          const shown = await screen.open(ctxOf(page, lang, testInfo, people))
          await settle(shown)
          for (const m of await motion(shown)) bad.push(`${screen.name}: ${m}`)
          const scroll = await shown.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)
          if (scroll === 'smooth') bad.push(`${screen.name}: smooth scrolling`)
          // Anything still running on a settled screen must be finite and not a move.
          const running = await shown.evaluate(() =>
            document
              .getAnimations()
              .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations === Infinity)
              .map((a) => `${(a as CSSAnimation).animationName ?? a.constructor.name} on ${(a.effect as KeyframeEffect).target?.tagName}`),
          )
          for (const r of running) bad.push(`${screen.name}: endless animation ${r}`)
        }
        expect(bad).toEqual([])
      })
    })
  }

  for (const lang of ['en', 'he'] as const) {
    test.describe(`bubble and pop (${lang})`, () => {
    test.use({ lang })
    test(`the bubble panel and the reaction pop do not move (${lang})`, async ({ page, people }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'the bubble is from 1120 px')
      test.slow()
      const t = STRINGS[lang]
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await watch(page)
      await page.goto('/people')
      await page.getByRole('button', { name: new RegExp(`^${t.dock.bubble.open}`) }).click()
      await expect(page.getByRole('dialog', { name: t.dock.listTitle })).toBeVisible()
      await settle(page)
      expect(await motion(page), 'the bubble panel').toEqual([])
      // A reaction chosen from the picker pops the Like button; a person made for the test likes a friend's post.
      const [ann, bo] = await people('a11y-m-rp', 2)
      await ann!.page.emulateMedia({ reducedMotion: 'reduce' })
      await watch(ann!.page)
      const created = await bo!.api.post('/api/data/posts', { data: { type: 'text', caption: `Pop ${bo!.handle}` } })
      const id: string = (await created.json()).data.id
      await ann!.page.goto(`/p/${id}`)
      const like = ann!.page.locator('[data-slot="post-card"]').getByRole('button', { name: t.postCard.like, exact: true })
      await like.click()
      await expect(like).toHaveAttribute('aria-pressed', 'true')
      await like.focus()
      await ann!.page.keyboard.press('ArrowUp')
      await ann!.page.getByRole('menuitemradio', { name: t.reactions.name.fire }).click()
      await settle(ann!.page)
      expect(await motion(ann!.page), 'the picker and the pop').toEqual([])
    })
    })
  }

  test('the detector sees the motion that reduced motion removes (sanity)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the desktop dialog')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await watch(page)
    await page.goto('/')
    await page.getByRole('banner').getByRole('button', { name: STRINGS.en.nav.post }).click()
    await expect(page.getByRole('dialog', { name: STRINGS.en.composer.title })).toBeVisible()
    expect((await motion(page)).length, 'the dialog zooms in without the preference').toBeGreaterThan(0)
  })
})

// Escape closes every dialog and popover, the focus goes back to the control that opened it, and Tab stays inside it.
interface Overlay {
  name: string
  only?: 'phone' | 'desktop'
  /** Needs a post with images (the dev S3 bucket, PP_E2E_S3=1). */
  needsBucket?: boolean
  /** Opens it; returns the trigger and the overlay. */
  open(page: Page, t: (typeof STRINGS)['en'], people: Ctx['people']): Promise<{ trigger: Locator; overlay: Locator; page?: Page; modal?: boolean }>
}
const first = (page: Page) => page.locator('[data-slot="post-card"]').first()
const OVERLAYS: Overlay[] = [
  {
    name: 'composer dialog',
    only: 'desktop',
    async open(page, t) {
      await page.goto('/')
      const trigger = page.getByRole('banner').getByRole('button', { name: t.nav.post })
      await trigger.click()
      return { trigger, overlay: page.getByRole('dialog', { name: t.composer.title }) }
    },
  },
  {
    name: 'likers dialog',
    async open(page, t) {
      await page.goto('/p/p-10')
      const trigger = first(page).locator('button:has([data-slot="likers-heart"], [data-slot="reaction-stack"])')
      await trigger.click()
      return { trigger, overlay: page.getByRole('dialog', { name: t.likers.title }) }
    },
  },
  {
    name: 'image viewer',
    needsBucket: true,
    async open(page, t) {
      await page.goto('/p/p-41')
      const trigger = page.locator('[data-slot="image-grid"] button').first()
      await trigger.click()
      return { trigger, overlay: page.getByRole('dialog', { name: t.media.viewer.title }) }
    },
  },
  {
    name: 'code viewer',
    async open(page, t) {
      await page.goto('/p/p-19')
      const trigger = first(page).getByRole('button', { name: t.repo.viewCode })
      await trigger.click()
      return { trigger, overlay: page.locator('[data-slot="code-viewer"]') }
    },
  },
  {
    name: 'reaction picker',
    async open(page, t) {
      await page.goto('/p/p-10')
      const trigger = first(page).getByRole('button', { name: t.postCard.like, exact: true })
      await trigger.focus()
      await page.keyboard.press('ArrowUp')
      return { trigger, overlay: page.getByLabel(t.reactions.pickerLabel).first(), modal: false }
    },
  },
  {
    name: 'listing dialog (from the post menu of an own post)',
    async open(_page, t, people) {
      const [ann] = await people('a11y-m-lo', 1)
      const created = await ann!.api.post('/api/data/posts', { data: { type: 'prompt', caption: `Mine ${ann!.handle}`, prompt: 'Explain this stack trace.' } })
      expect(created.ok()).toBe(true)
      const id: string = (await created.json()).data.id
      await ann!.page.goto(`/p/${id}`)
      const trigger = first(ann!.page).getByRole('button', { name: t.post.more })
      await trigger.click()
      await ann!.page.getByRole('menuitem', { name: t.post.listInMarket }).click()
      return { trigger, overlay: ann!.page.getByRole('dialog', { name: t.market.listing.titleNew }), page: ann!.page }
    },
  },
  {
    name: 'post menu',
    async open(page, t) {
      await page.goto('/p/p-10')
      const trigger = first(page).getByRole('button', { name: t.post.more })
      await trigger.click()
      return { trigger, overlay: page.getByRole('menu'), modal: false }
    },
  },
  {
    name: 'feed filter menu',
    async open(page, t) {
      await page.goto('/')
      const trigger = page.getByRole('button', { name: new RegExp(`^${t.feed.filterButton.split('{{')[0]}`) })
      await trigger.click()
      return { trigger, overlay: page.getByRole('menu').or(page.getByRole('listbox')).or(page.getByRole('dialog')).first(), modal: false }
    },
  },
  {
    name: 'market sort menu',
    async open(page, t) {
      await page.goto('/market')
      const trigger = page.getByRole('button', { name: new RegExp(`^${t.market.page.sortButton.split('{{')[0]}`) })
      await trigger.click()
      return { trigger, overlay: page.getByRole('menu').or(page.getByRole('listbox')).or(page.getByRole('dialog')).first(), modal: false }
    },
  },
  {
    name: 'top bar Messages popover',
    only: 'desktop',
    async open(page, t) {
      await page.goto('/')
      const trigger = page.getByRole('banner').getByRole('button', { name: new RegExp(`^${t.nav.messages}`) })
      await trigger.click()
      return { trigger, overlay: page.getByRole('dialog').first(), modal: false }
    },
  },
  {
    name: 'chat bubble panel',
    only: 'desktop',
    async open(page, t) {
      await page.goto('/people')
      const trigger = page.getByRole('button', { name: new RegExp(`^${t.dock.bubble.open}`) })
      await trigger.click()
      return { trigger, overlay: page.getByRole('dialog', { name: t.dock.listTitle }), modal: false }
    },
  },
]

for (const lang of ['en', 'he'] as const) {
  test.describe(`overlays: Escape and focus return (${lang})`, () => {
    test.use({ lang })
    for (const o of OVERLAYS) {
      test(o.name, async ({ page: fixturePage, people }, testInfo) => {
        test.skip(o.only !== undefined && o.only !== testInfo.project.name, `${o.only} only`)
        test.skip(o.needsBucket === true && process.env.PP_E2E_S3 !== '1', 'needs the dev S3 bucket')
        test.slow()
        const opened = await o.open(fixturePage, STRINGS[lang], people)
        const { trigger, overlay, modal = true } = opened
        const page = opened.page ?? fixturePage
        await expect(overlay).toBeVisible()
        await settle(page)
        if (modal) {
          // The focus is inside, and Tab and Shift+Tab keep it inside.
          const inside = () => overlay.evaluate((el) => el.contains(document.activeElement))
          expect(await inside(), 'the focus moved into the overlay').toBe(true)
          for (let i = 0; i < 12; i++) {
            await page.keyboard.press(i % 4 === 3 ? 'Shift+Tab' : 'Tab')
            expect(await inside(), `Tab ${i + 1} stayed inside`).toBe(true)
          }
        }
        await page.keyboard.press('Escape')
        await expect(overlay).toHaveCount(0)
        await expect(trigger).toBeFocused()
      })
    }
  })
}
