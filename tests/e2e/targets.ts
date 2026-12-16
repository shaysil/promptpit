import type { Page } from '@playwright/test'

/**
 * Visible buttons and links whose box, or `hit-area` pseudo-element, is under 44 x 44 px.
 * It first waits for the finite animations to end: a dialog opens with a zoom, and a box measured mid-zoom is smaller.
 */
export const smallTargets = async (page: Page) => {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  )
  return page.locator('a:visible, button:visible').evaluateAll((elements) =>
    elements.flatMap((el) => {
      const box = el.getBoundingClientRect()
      if (box.width <= 1 && box.height <= 1) return [] // visually hidden until focused (the skip link)
      // SPEC §10.1: two exemptions, both content that other people wrote. A link inside a caption, comment or message
      // (`user-link`) takes its size from the line (WCAG 2.5.8 "inline"), and a repository README is shown as it is.
      // Every link the app builds itself, in a sentence or not, must be 44 px.
      if (el.getAttribute('data-slot') === 'user-link' || el.closest('[data-slot="readme"]')) return []
      const after = getComputedStyle(el, '::after')
      const grown = after.content !== 'none' && after.position === 'absolute'
      const width = Math.max(box.width, grown ? parseFloat(after.width) || 0 : 0)
      const height = Math.max(box.height, grown ? parseFloat(after.height) || 0 : 0)
      const name = el.getAttribute('aria-label') ?? el.textContent
      return width < 43.5 || height < 43.5 ? [`${name}: ${width} x ${height}`] : []
    }),
  )
}
