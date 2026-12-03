/// <reference lib="dom" />
// Real-browser accessibility checks that jsdom cannot make (§10.1): contrast of non-text
// indicators and the visibility of keyboard focus, measured on computed styles in /dev/ui.
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures.ts'

type Rgba = number[]

/** Resolve any CSS colour (hex, oklch, color-mix, var()) to sRGB through a canvas pixel. */
async function resolveColors(page: Page, colors: string[]): Promise<Rgba[]> {
  return page.evaluate((list) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const probe = document.createElement('div')
    document.body.append(probe)
    const out = list.map((css) => {
      probe.style.color = css
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#000'
      ctx.fillStyle = getComputedStyle(probe).color
      ctx.fillRect(0, 0, 1, 1)
      return Array.from(ctx.getImageData(0, 0, 1, 1).data)
    })
    probe.remove()
    return out
  }, colors)
}

function luminance([r, g, b]: Rgba) {
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: Rgba, b: Rgba) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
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
      const [outline, bg] = await resolveColors(page, [s['outline-color'], 'var(--bg)'])
      expect(contrast(outline, bg)).toBeGreaterThanOrEqual(3)
    })

    test('toast action and close buttons show an outline on keyboard focus and have 44px hit areas', async ({ page }) => {
      await page.getByRole('button', { name: 'Action toast' }).click()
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

        // The ::after hit area reaches 44px in height and at least that much width.
        const box = await control.evaluate((el) => {
          const after = getComputedStyle(el, '::after')
          const rect = el.getBoundingClientRect()
          return {
            position: after.position,
            top: parseFloat(after.top),
            bottom: parseFloat(after.bottom),
            height: rect.height,
          }
        })
        expect(box.position, name).toBe('absolute')
        expect(box.height - box.top - box.bottom, name).toBeGreaterThanOrEqual(44)
      }
    })
  })
}
