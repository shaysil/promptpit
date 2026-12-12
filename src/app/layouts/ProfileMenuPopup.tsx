import { useState } from 'react'
import { LogOutIcon, SettingsIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useMatch } from 'react-router'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useFirstOpenFocus, type MenuOpenHint } from '@/components/menu-open'
import { useSignOut } from '@/features/settings/useSignOut'
import { NAV_ITEMS } from './nav-config'
import type { NavVariant } from './NavItem'
import { ProfileTriggerContent, profileTriggerClass } from './ProfileTrigger'

const PROFILE = NAV_ITEMS.find((item) => item.id === 'profile')!

/**
 * The menu of the Profile item (SPEC §6.1), with its trigger: My profile, Settings and Sign out. Like the other menus it
 * adds no history entry; the bar outlives the page, so the menu closes when the location changes (Back). It loads on the
 * first touch of the item (ProfileMenu.tsx, SPEC §10.2), so it starts open.
 */
export default function ProfileMenuPopup({ variant, hint }: { variant: NavVariant; hint?: MenuOpenHint }) {
  const { t } = useTranslation()
  const afterOpen = useFirstOpenFocus(hint)
  const { key } = useLocation()
  const active = useMatch({ path: PROFILE.to, end: false }) !== null
  // Held here, not in the menu: closing and reopening it must not free the item while the request is out.
  const { signOut, pending } = useSignOut()
  const [open, setOpen] = useState(true)
  const [shownAt, setShownAt] = useState(key)
  if (shownAt !== key) {
    setShownAt(key)
    setOpen(false)
  }
  const bottom = variant === 'bottom'

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} onOpenChangeComplete={afterOpen}>
      <DropdownMenuTrigger
        aria-current={active ? 'page' : undefined}
        className={profileTriggerClass(variant, active)}
      >
        <ProfileTriggerContent variant={variant} active={active} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side={bottom ? 'top' : 'bottom'} align="end" className="w-auto min-w-44">
        <DropdownMenuLinkItem closeOnClick className="min-h-11" render={<Link to={PROFILE.to} />}>
          <PROFILE.icon aria-hidden />
          {t('nav.myProfile')}
        </DropdownMenuLinkItem>
        <DropdownMenuLinkItem closeOnClick className="min-h-11" render={<Link to="/settings" />}>
          <SettingsIcon aria-hidden />
          {t('settings.title')}
        </DropdownMenuLinkItem>
        {/* Stays open: the item shows it is held, and a failure leaves it there to try again. */}
        <DropdownMenuItem closeOnClick={false} disabled={pending} className="min-h-11" onClick={() => void signOut()}>
          <LogOutIcon aria-hidden className="rtl:-scale-x-100" />
          {t('auth.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
