// Helpers of the accessibility specs (a11y*.spec.ts): the axe audit, the settle wait, and the language and theme guards.
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect } from './fixtures.ts'

/** WCAG 2.0 to 2.2, levels A and AA (SPEC §10.1), plus axe's best practices (landmarks, regions, heading order, ...). */
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

/**
 * Best-practice rules that do not apply to this app, each with the reason. A WCAG rule is never listed here.
 * - `page-has-heading-one`: a dialog or a viewer opens over a page that has its own h1; the rule runs on whole documents.
 */
export const WAIVED_RULES: Readonly<Record<string, string>> = {
  'aria-allowed-role':
    'The mention and chat boxes are textareas with role=combobox (the ARIA 1.2 pattern for a text box with a suggestion list). ARIA in HTML does not list it for textarea, but every screen reader supports it; best practice only, no WCAG criterion.',
}

/** The focus sentinels of Base UI popups: aria-hidden, tabindex 0, no content. They forward focus; they are not controls. */
const LIBRARY_GUARDS = '[data-base-ui-focus-guard]'
/** Popups portal out of `main`, so the region rule flags them; they are widgets opened by a control, not page content. */
const POPUP = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-base-ui-inert], [data-slot$="popup"], [data-slot$="content"]'

/** The screen really is in the language and theme of the run, so the audit does not read the wrong one. */
export async function expectLangTheme(page: Page, lang: 'en' | 'he', theme: 'light' | 'dark') {
  const html = page.locator('html')
  await expect(html).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr')
  await expect(html).toHaveAttribute('lang', lang)
  if (theme === 'dark') await expect(html).toHaveClass(/(^|\s)dark(\s|$)/)
  else await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/)
}

/** Waits for the network and for the finite animations (a dialog zooms in; a half-faded element has a blended colour). */
export async function settle(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  )
}

/** Every axe violation of the page (any impact), one line each, for `expect(...).toEqual([])`. */
export async function axeViolations(page: Page, options: { include?: string } = {}): Promise<string[]> {
  await settle(page)
  const builder = new AxeBuilder({ page }).withTags(AXE_TAGS).disableRules(Object.keys(WAIVED_RULES)).exclude(LIBRARY_GUARDS)
  if (options.include) builder.include(options.include)
  const { violations } = await builder.analyze()
  const popups = await page.evaluate(
    ({ selector, targets }) => targets.map((t) => (document.querySelector(t)?.closest(selector) ?? null) !== null),
    {
      selector: POPUP,
      targets: violations.filter((v) => v.id === 'region').flatMap((v) => v.nodes.map((n) => String(n.target[n.target.length - 1]))),
    },
  )
  let next = 0
  return violations.flatMap((v) =>
    v.nodes.flatMap((n) => {
      if (v.id === 'region' && popups[next++]) return []
      return [`${v.id} (${v.impact}): ${n.target.join(' ')} :: ${(n.failureSummary ?? '').split('\n').slice(1, 3).join(' ').trim()}`]
    }),
  )
}
