import { test as base, expect } from '@playwright/test'

export type E2eLang = 'en' | 'he'
export type E2eTheme = 'system' | 'light' | 'dark'

interface Options {
  /** UI language written to `pp.ui` before the app loads. */
  lang: E2eLang
  /** Theme preference written to `pp.ui` before the app loads. */
  theme: E2eTheme
}

/**
 * `test` with `lang` and `theme` options (`test.use({ lang: 'he' })`). An init script seeds
 * `pp.ui` before the first script runs, and only when the app has not written its own yet, so
 * a language switched during the test survives a reload. M2.7 and M9.1 extend this with `pp.session`.
 */
export const test = base.extend<Options>({
  lang: ['en', { option: true }],
  theme: ['light', { option: true }],
  page: async ({ page, lang, theme }, provide) => {
    await page.addInitScript(
      ({ lang, theme }) => {
        try {
          if (localStorage.getItem('pp.ui') === null) {
            localStorage.setItem('pp.ui', JSON.stringify({ language: lang, theme }))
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
