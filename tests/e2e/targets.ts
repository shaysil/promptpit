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
      // WCAG 2.5.8 "inline": a link inside a sentence takes its size from the line (README and comment prose).
      const inSentence =
        el.tagName === 'A' &&
        getComputedStyle(el).display === 'inline' &&
        Array.from(el.parentElement?.childNodes ?? []).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 1)
      // The README of a repository is the repository's own page, shown as it is: its links (badges, list links) are content, not controls.
      if (inSentence || el.closest('[data-slot="readme"]')) return []
      const after = getComputedStyle(el, '::after')
      const grown = after.content !== 'none' && after.position === 'absolute'
      const width = Math.max(box.width, grown ? parseFloat(after.width) || 0 : 0)
      const height = Math.max(box.height, grown ? parseFloat(after.height) || 0 : 0)
      const name = el.getAttribute('aria-label') ?? el.textContent
      return width < 43.5 || height < 43.5 ? [`${name}: ${width} x ${height}`] : []
    }),
  )
}
