import { Outlet } from 'react-router'
import { Mascot } from '@/design/Mascot'
import { LanguageToggle } from '@/features/auth-ui/LanguageToggle'
import { CardBackdrop, DesktopConfetti, PhoneConfetti } from './SignInDecor'
import { MAIN_ID, SkipLink } from './SkipLink'

/**
 * Layout of /welcome and /welcome/create (SPEC §6.2, §7.6; docs/design/SIGN-IN.md §2): a `--brand-soft` page with the
 * language toggle in its top inline-end corner, the frosted card (<main>) and Pit.
 * Pit walks in place here (the `walk` expression, owner decision 2026-12-11; still under reduced motion).
 * - From 1024 px two sides: the card (480 px, never narrower) at the inline-start, Pit (500 px) and
 *   confetti at the inline-end, and three shapes behind the card. Under ~1200 px the art side shrinks and Pit with it.
 * - 640 to 1023 px one centred column: Pit (200 px) standing on the card's top edge, 30 px over it.
 * - Under 640 px Pit (150 px) over the card's top edge, the card full width with 16 px margins, a few confetti pieces.
 * The row follows the page direction, so Hebrew mirrors it; Pit is never mirrored. All decoration is `aria-hidden`, takes
 * no pointer events and stays clear of the form and the toggle. /onboarding keeps AuthLayout.
 */
export function SignInLayout() {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-brand-soft text-ink">
      <SkipLink />
      <PhoneConfetti className="inset-x-0 top-0 h-50 sm:hidden" />
      {/* In the page's flow on phones, in its corner from 640 px (16 px down). The button keeps its 20 px padding and
          44 px target, so its box sits 8 px from the side and its text ends 28 px in (SIGN-IN.md §2). Above Pit (z-20 over
          z-10), so Pit can never paint over it on a narrow phone. */}
      <div className="relative z-20 flex justify-end ps-4 pe-2 pt-1 sm:absolute sm:end-2 sm:top-4 sm:p-0">
        <LanguageToggle />
      </div>
      <div className="relative mx-auto flex max-w-[1200px] flex-col items-center px-4 pb-4 sm:min-h-dvh sm:justify-center sm:py-16 lg:flex-row lg:justify-between lg:gap-10 lg:px-16 lg:py-10">
        <CardBackdrop className="inset-0 hidden lg:block" />
        <div
          data-slot="sign-in-decor"
          aria-hidden="true"
          className="pointer-events-none relative z-10 -mt-9 -mb-7.5 flex justify-center sm:mt-0 lg:hidden"
        >
          <Mascot expression="walk" size={150} className="sm:hidden" />
          <Mascot expression="walk" size={200} className="hidden sm:block" />
        </div>
        <main
          id={MAIN_ID}
          tabIndex={-1}
          className="frosted-card relative flex w-full max-w-[480px] min-w-0 flex-col gap-5 rounded-card px-5 pt-5.5 pb-2 shadow-card outline-none sm:gap-6 sm:px-10 sm:pt-9 sm:pb-6 lg:flex-[0_0_480px]"
        >
          <Outlet />
        </main>
        <div className="relative hidden min-h-[600px] min-w-0 flex-[1_1_460px] items-center justify-center lg:flex">
          <DesktopConfetti className="inset-0" />
          <div data-slot="sign-in-decor" aria-hidden="true" className="pointer-events-none relative flex w-full justify-center">
            <Mascot expression="walk" size={500} className="h-auto max-w-full" />
          </div>
        </div>
      </div>
    </div>
  )
}
