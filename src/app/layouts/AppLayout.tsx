import { Outlet } from 'react-router'
import { useBreakpoint } from '../useBreakpoint'
import { BottomNav } from './BottomNav'
import { CurrentUserLink } from './CurrentUserLink'
import { IconRail } from './IconRail'
import { RightRail } from './RightRail'
import { SideNav } from './SideNav'
import { MAIN_ID, SkipLink } from './SkipLink'
import { Wordmark } from './Wordmark'

/** The signed-in shell (SPEC §6.1): phone top bar + bottom nav, tablet icon rail, desktop three columns. */
export function AppLayout() {
  const bp = useBreakpoint()
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <SkipLink />
      {bp === 'phone' ? (
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-panel ps-4 pe-2">
          <Wordmark />
          <CurrentUserLink />
        </header>
      ) : null}
      <div className="mx-auto flex w-full max-w-[75rem]">
        {bp === 'tablet' ? <IconRail /> : null}
        {bp === 'desktop' ? <SideNav /> : null}
        <main
          id={MAIN_ID}
          tabIndex={-1}
          className={
            bp === 'phone'
              ? 'min-w-0 flex-1 px-2.5 pt-3 pb-24 outline-none'
              : 'mx-auto w-full max-w-160 min-w-0 flex-1 px-4 py-4 outline-none'
          }
        >
          <Outlet />
        </main>
        {bp === 'desktop' ? <RightRail /> : null}
      </div>
      {bp === 'phone' ? <BottomNav /> : null}
    </div>
  )
}
