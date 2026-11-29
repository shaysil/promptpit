/// <reference lib="dom" />
import { test as base, expect } from '@playwright/test'

/** `auto` writes no language, so the app detects it from the browser (`navigator.languages`). */
export type E2eLang = 'en' | 'he' | 'auto'
export type E2eTheme = 'system' | 'light' | 'dark'

interface Options {
  /** UI language written to `pp.ui` before the app loads; `auto` leaves detection to the app. */
  lang: E2eLang
  /** Theme preference written to `pp.ui` before the app loads. */
  theme: E2eTheme
}

/**
 * `test` with `lang` and `theme` options (`test.use({ lang: 'he' })`). An init script seeds
 * `pp.ui` before the first script runs, only in the top frame (not in iframes such as the live
 * preview), and only when the app has not written its own yet, so a language switched during the
 * test survives a reload. M2.7 and M9.1 extend this with `pp.session`.
 */
export const test = base.extend<Options>({
  lang: ['en', { option: true }],
  theme: ['light', { option: true }],
  page: async ({ page, lang, theme }, provide) => {
    await page.addInitScript(
      ({ lang, theme }) => {
        if (window !== window.top) return
        try {
          if (localStorage.getItem('pp.ui') === null) {
            const ui: { theme: string; language?: string } = { theme }
            if (lang !== 'auto') ui.language = lang
            localStorage.setItem('pp.ui', JSON.stringify(ui))
          }
        } catch {
          // Storage blocked: the app falls back to its defaults.
        }
      },
      { lang, theme },
    )
    await provide(page)
  },
})

export { expect }
