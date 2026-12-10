import { Outlet } from 'react-router'
import { MAIN_ID, SkipLink } from './SkipLink'

/**
 * Layout for /onboarding (SPEC §6.2; docs/design/SIGN-IN.md §2, §3): no navigation, one card. The page is `--brand-soft`
 * and the card the sign-in pages' frosted one (480 px at most, 22 px 20 px under 640 px, 36 px 40 px from there), with the
 * app icon at its top; no Pit (MASCOT.md: not on onboarding). /welcome and /welcome/create have SignInLayout.
 */
export function AuthLayout() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-brand-soft px-4 py-8 text-ink sm:py-16">
      <SkipLink />
      <main
        id={MAIN_ID}
        tabIndex={-1}
        className="frosted-card flex w-full max-w-[480px] min-w-0 flex-col gap-5 rounded-card px-5 pt-5.5 pb-5 shadow-card outline-none sm:gap-6 sm:px-10 sm:pt-9 sm:pb-8"
      >
        <Outlet />
      </main>
    </div>
  )
}
