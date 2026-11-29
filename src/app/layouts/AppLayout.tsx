import { Outlet, useMatches } from 'react-router'
import { cn } from '@/lib/utils'
import { useBreakpoint } from '../useBreakpoint'
import { BottomNav } from './BottomNav'
import { CurrentUserLink } from './CurrentUserLink'
import { IconRail } from './IconRail'
import { RightRail } from './RightRail'
import { SideNav } from './SideNav'
import { MAIN_ID, SkipLink } from './SkipLink'
import { useFocusMainOnNavigate } from './useFocusMainOnNavigate'
import { Wordmark } from './Wordmark'

/** Route `handle.chrome === false` hides the phone top bar and bottom nav (full-screen pages). */
export interface RouteHandle {
  chrome?: boolean
}

/** The signed-in shell (SPEC §6.1): phone top bar + bottom nav, tablet icon rail, desktop three columns. */
export function AppLayout() {
  const bp = useBreakpoint()
  useFocusMainOnNavigate()
  // /compose is full screen on phones: no top bar, no bottom nav.
  const chrome = !useMatches().some((m) => (m.handle as RouteHandle | undefined)?.chrome === false)
  const phoneChrome = bp === 'phone' && chrome
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <SkipLink />
      {phoneChrome ? (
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
              ? cn('min-w-0 flex-1 px-2.5 pt-3 outline-none', chrome ? 'pb-24' : 'pb-6')
              : 'mx-auto w-full max-w-160 min-w-0 flex-1 px-4 py-4 outline-none'
          }
        >
          <Outlet />
        </main>
        {bp === 'desktop' ? <RightRail /> : null}
      </div>
      {phoneChrome ? <BottomNav /> : null}
    </div>
  )
}
