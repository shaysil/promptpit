// Accessibility of every screen and important state (SPEC §10.1, PLAN MK.15 and UX.9): axe (WCAG 2.0 to 2.2 A and AA plus the
// best practices) finds no violation of any impact, in English and Hebrew, light and dark, on the phone and the desktop
// project; and on the phone every button and link is at least 44 x 44 px. The screens are listed in a11y-screens.ts.
import { axeViolations, expectLangTheme } from './a11y-helpers.ts'
import { ADMIN_SCREENS, MEMBER_SCREENS, PEOPLE_SCREENS, SIGNED_OUT_SCREENS, STRINGS, type Screen } from './a11y-screens.ts'
import { expect, test } from './fixtures.ts'
import { smallTargets } from './targets.ts'

const GROUPS: Array<{ title: string; screens: Screen[]; account: 'member' | 'admin' | 'none' }> = [
  { title: 'signed in', screens: MEMBER_SCREENS, account: 'member' },
  { title: 'admin', screens: ADMIN_SCREENS, account: 'admin' },
  { title: 'signed out', screens: SIGNED_OUT_SCREENS, account: 'none' },
  { title: 'two or three people', screens: PEOPLE_SCREENS, account: 'none' },
]

for (const lang of ['en', 'he'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    for (const group of GROUPS) {
      test.describe(`a11y, ${group.title} (${lang}, ${theme})`, () => {
        test.use({ lang, theme, account: group.account })
        test.beforeEach(async ({ page }) => {
          await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme })
        })

        for (const screen of group.screens) {
          test(screen.name, async ({ page, people }, testInfo) => {
            const project = testInfo.project.name as 'phone' | 'desktop'
            test.skip(screen.only !== undefined && screen.only !== project, `${screen.only} only`)
            test.skip(screen.needsBucket === true && process.env.PP_E2E_S3 !== '1', 'posts with images need the dev S3 bucket (PP_E2E_S3=1)')
            test.slow()
            const shown = await screen.open({ page, t: STRINGS[lang], lang, theme, spec: 's', project, testInfo, people })
            if (shown !== page) await shown.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme })
            await expectLangTheme(shown, lang, theme)
            const label = `${screen.name} (${lang}, ${theme}, ${project})`
            expect.soft(await axeViolations(shown), `${label}: axe violations`).toEqual([])
            if (project === 'phone') expect.soft(await smallTargets(shown), `${label}: targets under 44 px`).toEqual([])
          })
        }
      })
    }
  }
}
