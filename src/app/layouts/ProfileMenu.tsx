import { useMatch } from 'react-router'
import { useDeferredMenu } from '@/components/useDeferredMenu'
import { once } from '@/lib/deferred'
import { NAV_ITEMS } from './nav-config'
import type { NavVariant } from './NavItem'
import { ProfileTriggerContent, profileTriggerClass } from './ProfileTrigger'

const PROFILE = NAV_ITEMS.find((item) => item.id === 'profile')!

// The menu (Base UI's menu and its positioning code) loads on the first touch of the item, not with the feed (SPEC §10.2).
const loadProfileMenu = once(() => import('./ProfileMenuPopup'))

/**
 * The Profile item of both bars (SPEC §6.1): it looks like its neighbours, with the avatar for an icon, and opens a
 * menu with My profile, Settings and Sign out (ProfileMenuPopup). Until the menu code has loaded the item is a plain
 * button that asks for it.
 */
export function ProfileMenu({ variant }: { variant: NavVariant }) {
  const active = useMatch({ path: PROFILE.to, end: false }) !== null
  const { Popup, hint, plainProps } = useDeferredMenu(loadProfileMenu)
  if (Popup) return <Popup variant={variant} hint={hint} />
  return (
    <button
      type="button"
      {...plainProps}
      aria-current={active ? 'page' : undefined}
      className={profileTriggerClass(variant, active)}
    >
      <ProfileTriggerContent variant={variant} active={active} />
    </button>
  )
}
