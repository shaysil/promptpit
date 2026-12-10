import { Outlet } from 'react-router'
import { MAIN_ID, SkipLink } from './SkipLink'
import { Wordmark } from './Wordmark'

/**
 * Layout for /onboarding (SPEC §6.2): no navigation, one centered card. /welcome and /welcome/create have SignInLayout.
 */
export function AuthLayout() {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-page px-4 py-8 text-ink">
      <SkipLink />
      <Wordmark className="mb-6" />
      <main
        id={MAIN_ID}
        tabIndex={-1}
        className="w-full max-w-md rounded-card border border-line bg-panel p-5 shadow-card outline-none"
      >
        <Outlet />
      </main>
    </div>
  )
}
