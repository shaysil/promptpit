// Real-browser accessibility checks that jsdom cannot make (§10.1): contrast of non-text
// indicators and the visibility of keyboard focus, measured on computed styles in /dev/ui.
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures.ts'

/** sRGB red, green, blue (0-255) and alpha (0-1). */
type Rgba = [number, number, number, number]
type Rgb = [number, number, number]

/**
 * Resolve any CSS colour (hex, oklch, color-mix, var(), rgba) to sRGB plus alpha through a canvas pixel.
 * The fill style is primed with a sentinel, so a colour the canvas cannot parse throws instead of
 * silently reading as black.
 */
async function resolveColors(page: Page, colors: string[]): Promise<Rgba[]> {
  return page.evaluate((list) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const probe = document.createElement('div')
    document.body.append(probe)
    const out = list.map((css) => {
      probe.style.color = css
      const computedColor = getComputedStyle(probe).color
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#010203'
      ctx.fillStyle = computedColor
      if (ctx.fillStyle === '#010203') throw new Error(`Unparsed colour: "${css}" (computed "${computedColor}")`)
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = Array.from(ctx.getImageData(0, 0, 1, 1).data)
      return [r, g, b, a / 255] as Rgba
    })
    probe.remove()
    return out
  }, colors)
}

/** Composite a (possibly translucent) foreground over an opaque background: c = a*fg + (1-a)*bg. */
function blend(fg: Rgba, bg: Rgba): Rgb {
  expect(bg[3], `background ${JSON.stringify(bg)} must be opaque`).toBe(1)
  const a = fg[3]
  return [0, 1, 2].map((i) => a * fg[i] + (1 - a) * bg[i]) as Rgb
}

function luminance([r, g, b]: Rgb) {
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** WCAG contrast of `fg` as it appears drawn over the opaque `bg`. */
function contrast(fg: Rgba, bg: Rgba) {
  const [hi, lo] = [luminance(blend(fg, bg)), luminance(blend(bg, bg))].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

interface HitArea {
  position: string
  content: string
  /** Used size of the ::after box. */
  width: number
  height: number
  /** Padding box of the host (border excluded): what the ::after percentages resolve against. */
  clientWidth: number
  clientHeight: number
}

function hitArea(locator: Locator): Promise<HitArea> {
  return locator.evaluate((el) => {
    const after = getComputedStyle(el, '::after')
    return {
      position: after.position,
      content: after.content,
      width: parseFloat(after.width),
      height: parseFloat(after.height),
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
    }
  })
}

/** The ::after hit area is at least 44x44, whatever the border, and is max(100%, 44px) of the padding box. */
async function expectHitArea(name: string, locator: Locator) {
  await locator.scrollIntoViewIfNeeded()
  const h = await hitArea(locator)
  console.log(`hit-area ${name}: ${h.width}x${h.height} (padding box ${h.clientWidth}x${h.clientHeight})`)
  expect(h.position, name).toBe('absolute')
  expect(h.content, name).not.toBe('none')
  expect(h.width, `${name} width`).toBeGreaterThanOrEqual(44)
  expect(h.height, `${name} height`).toBeGreaterThanOrEqual(44)
  expect(h.width, `${name} width is max(100%, 44px) of the padding box`).toBeCloseTo(Math.max(h.clientWidth, 44), 0)
  expect(h.height, `${name} height is max(100%, 44px) of the padding box`).toBeCloseTo(Math.max(h.clientHeight, 44), 0)
}

function computed(locator: Locator, props: string[]) {
  return locator.evaluate((el, names) => {
    const cs = getComputedStyle(el)
    return Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(n)]))
  }, props)
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`gallery accessibility (${theme})`, () => {
    test.skip(({ isMobile }) => isMobile, 'desktop project is enough')
    test.use({ theme })

    test.beforeEach(async ({ page }) => {
      await page.goto('/dev/ui')
      await expect(page.getByRole('heading', { level: 1, name: 'UI gallery' })).toBeVisible()
      if (theme === 'dark') await expect(page.locator('html')).toHaveClass(/dark/)
      else await expect(page.locator('html')).not.toHaveClass(/dark/)
    })

    test('the unchecked switch track border has at least 3:1 against the panel and the page', async ({ page }) => {
      const track = page.locator('[data-slot=switch][data-unchecked]').first()
      await track.scrollIntoViewIfNeeded()
      await expect(track).toBeVisible()
      const s = await computed(track, ['border-top-color', 'border-top-width', 'background-color'])
      expect(parseFloat(s['border-top-width'])).toBeGreaterThanOrEqual(2)
      const [border, panel, bg] = await resolveColors(page, [s['border-top-color'], 'var(--panel)', 'var(--bg)'])
      expect(contrast(border, panel)).toBeGreaterThanOrEqual(3)
      expect(contrast(border, bg)).toBeGreaterThanOrEqual(3)
      // The thumb is an indicator too: it must clear 3:1 against the track it sits on.
      const thumb = await computed(page.locator('[data-slot=switch-thumb][data-unchecked]').first(), [
        'background-color',
      ])
      const [thumbColor, trackColor] = await resolveColors(page, [thumb['background-color'], s['background-color']])
      expect(contrast(thumbColor, trackColor)).toBeGreaterThanOrEqual(3)
    })

    test('the highlighted menu item shows a visible outline', async ({ page }) => {
      await page.getByRole('button', { name: 'Menu', exact: true }).click()
      const menu = page.getByRole('menu')
      await expect(menu).toBeVisible()
      await page.keyboard.press('ArrowDown')
      const item = menu.locator('[data-highlighted]').first()
      await expect(item).toBeVisible()
      const s = await computed(item, ['outline-style', 'outline-width', 'outline-color'])
      expect(s['outline-style']).not.toBe('none')
      expect(parseFloat(s['outline-width'])).toBeGreaterThanOrEqual(2)
      const popup = await computed(menu, ['background-color'])
      const [outline, popupBg] = await resolveColors(page, [s['outline-color'], popup['background-color']])
      expect(contrast(outline, popupBg)).toBeGreaterThanOrEqual(3)
    })

    test('a keyboard-focused button shows a visible outline', async ({ page }) => {
      const button = page.getByRole('button', { name: 'Post', exact: true }).first()
      await button.focus()
      await page.keyboard.press('Shift+Tab')
      await expect(button).not.toBeFocused()
      await page.keyboard.press('Tab')
      await expect(button).toBeFocused()
      const s = await computed(button, ['outline-style', 'outline-width', 'outline-color'])
      expect(s['outline-style']).not.toBe('none')
      expect(parseFloat(s['outline-width'])).toBeGreaterThanOrEqual(2)
      const [outline, bg, panel] = await resolveColors(page, [s['outline-color'], 'var(--bg)', 'var(--panel)'])
      expect(contrast(outline, bg)).toBeGreaterThanOrEqual(3)
      expect(contrast(outline, panel)).toBeGreaterThanOrEqual(3)
    })

    test('toast action and close buttons show an outline on keyboard focus', async ({ page }) => {
      await page.getByRole('button', { name: 'Action toast', exact: true }).click()
      const toast = page.locator('[data-sonner-toast]', { hasText: 'A new version is ready' })
      await expect(toast).toBeVisible()
      for (const [name, selector] of [
        ['Reload', '[data-button]'],
        ['Close', '[data-close-button]'],
      ] as const) {
        const control = toast.locator(selector)
        await expect(control, name).toBeVisible()
        // Keyboard focus (not a click) so :focus-visible matches.
        await page.keyboard.press('Tab') // switch to keyboard modality so :focus-visible matches
        await control.focus()
        await expect(control, name).toBeFocused()
        const s = await computed(control, ['outline-style', 'outline-width', 'outline-color', 'box-shadow'])
        expect(s['outline-style'], name).toBe('solid')
        expect(parseFloat(s['outline-width']), name).toBeGreaterThanOrEqual(2)
        expect(s['box-shadow'], name).toBe('none')
        const [outline, popover] = await resolveColors(page, [s['outline-color'], 'var(--popover)'])
        expect(contrast(outline, popover), name).toBeGreaterThanOrEqual(3)
      }
    })

    test('small controls have a hit area of at least 44x44 measured from the padding box', async ({ page }) => {
      await expectHitArea('Button sm', page.getByRole('button', { name: 'Small', exact: true }).first())
      await expectHitArea('Button icon-sm', page.getByRole('button', { name: 'Delete', exact: true }).first())
      const switches = page.locator('[data-slot=switch]')
      expect(await switches.count()).toBeGreaterThanOrEqual(3)
      for (let i = 0; i < (await switches.count()); i++) await expectHitArea(`Switch ${i}`, switches.nth(i))
      await expectHitArea('Toggle sm', page.getByRole('button', { name: 'Chip one', exact: true }))
      await expectHitArea('Toggle sm outline', page.getByRole('button', { name: 'Outline one', exact: true }))
      await expectHitArea('Toggle default', page.getByRole('button', { name: 'Prompt', exact: true }).first())
      await expectHitArea('Tabs trigger', page.getByRole('tab', { name: 'Friends', exact: true }))
      await expectHitArea('InputGroupButton xs', page.getByRole('button', { name: 'Go', exact: true }))
      await expectHitArea('InputGroupButton icon-xs', page.getByRole('button', { name: 'Clear (xs)', exact: true }))
      await expectHitArea('InputGroupButton icon-sm', page.getByRole('button', { name: 'Add (sm)', exact: true }))
    })

    test('toast close and action buttons have a hit area of at least 44x44, even for a short label', async ({ page }) => {
      await page.getByRole('button', { name: 'Action toast', exact: true }).click()
      const long = page.locator('[data-sonner-toast]', { hasText: 'A new version is ready' })
      await expect(long).toBeVisible()
      await expectHitArea('toast action (Reload)', long.locator('[data-button]'))
      await expectHitArea('toast close', long.locator('[data-close-button]'))

      await page.getByRole('button', { name: 'Short action toast', exact: true }).click()
      const short = page.locator('[data-sonner-toast]', { hasText: 'Saved' })
      await expect(short).toBeVisible()
      const action = short.locator('[data-button]')
      await expect(action).toHaveText('OK')
      await expectHitArea('toast action (OK)', action)
      await expectHitArea('toast close (short)', short.locator('[data-close-button]'))
    })
  })
}
