import { Outlet } from 'react-router'
import { MAIN_ID, SkipLink } from './SkipLink'

/**
 * Layout for /onboarding (SPEC §6.2, §7.6): no navigation, one card on the sign-in pages' `--brand-soft` page, sized like
 * their card (480 px at most, 22 px 20 px under 640 px, 36 px 40 px from there) but solid: `--bg` with a `--line` border.
 * The frosted card and the display title are for /welcome and /welcome/create only (SIGN-IN.md). No Pit (MASCOT.md).
 */
export function AuthLayout() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-brand-soft px-4 py-8 text-ink sm:py-16">
      <SkipLink />
      <main
        id={MAIN_ID}
        tabIndex={-1}
        className="flex w-full max-w-[480px] min-w-0 flex-col gap-5 rounded-card border border-line bg-bg px-5 pt-5.5 pb-5 shadow-card outline-none sm:gap-6 sm:px-10 sm:pt-9 sm:pb-8"
      >
        <Outlet />
      </main>
    </div>
  )
}
