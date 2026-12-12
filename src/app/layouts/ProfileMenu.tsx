import { Suspense, lazy, useEffect, useState } from 'react'
import { useMatch } from 'react-router'
import { hintFromClick, hintFromKey, type MenuOpenHint } from '@/components/menu-open'
import { once, whenIdle } from '@/lib/deferred'
import { NAV_ITEMS } from './nav-config'
import type { NavVariant } from './NavItem'
import { ProfileTriggerContent, profileTriggerClass } from './ProfileTrigger'

const PROFILE = NAV_ITEMS.find((item) => item.id === 'profile')!

// The menu (Base UI's menu and its positioning code) loads on the first touch of the item, not with the feed (SPEC §10.2).
const loadProfileMenu = once(() => import('./ProfileMenuPopup'))
const ProfileMenuPopup = lazy(loadProfileMenu)

/**
 * The Profile item of both bars (SPEC §6.1): it looks like its neighbours, with the avatar for an icon, and opens a
 * menu with My profile, Settings and Sign out (ProfileMenuPopup). Until the menu code has loaded the item is a plain
 * button that asks for it.
 */
export function ProfileMenu({ variant }: { variant: NavVariant }) {
  const active = useMatch({ path: PROFILE.to, end: false }) !== null
  const [pressed, setPressed] = useState(false)
  const [hint, setHint] = useState<MenuOpenHint>()
  // Once the page is idle, so a tap on a slow network finds the code there.
  useEffect(() => whenIdle(() => void loadProfileMenu()), [])
  const plain = (
    <button
      type="button"
      aria-haspopup="menu"
      aria-expanded={false}
      aria-current={active ? 'page' : undefined}
      className={profileTriggerClass(variant, active)}
      onPointerEnter={() => void loadProfileMenu()}
      onFocus={() => void loadProfileMenu()}
      onPointerDown={() => void loadProfileMenu()}
      onKeyDown={(event) => {
        const key = hintFromKey(event)
        if (!key) return
        event.preventDefault()
        setHint(key)
        setPressed(true)
      }}
      onClick={(event) => {
        setHint(hintFromClick(event))
        setPressed(true)
      }}
    >
      <ProfileTriggerContent variant={variant} active={active} />
    </button>
  )
  return pressed ? <Suspense fallback={plain}><ProfileMenuPopup variant={variant} hint={hint} /></Suspense> : plain
}
