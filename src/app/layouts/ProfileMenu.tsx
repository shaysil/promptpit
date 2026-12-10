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
import { useSignOut } from '@/features/settings/useSignOut'
import { cn } from '@/lib/utils'
import { MyAvatar } from './MyAvatar'
import { NAV_ITEMS } from './nav-config'
import { ActiveBar, BOTTOM_ITEM_ACTIVE_CLASS, BOTTOM_ITEM_CLASS, TOP_ITEM_ACTIVE_CLASS, TOP_ITEM_CLASS, type NavVariant } from './NavItem'

const PROFILE = NAV_ITEMS.find((item) => item.id === 'profile')!

/**
 * The Profile item of both bars (SPEC §6.1): it looks like its neighbours, with the avatar for an icon, and opens a
 * menu with My profile, Settings and Sign out. Like the other menus it adds no history entry; the bar outlives the
 * page, so the menu closes when the location changes (Back).
 */
export function ProfileMenu({ variant }: { variant: NavVariant }) {
  const { t } = useTranslation()
  const { key } = useLocation()
  const active = useMatch({ path: PROFILE.to, end: false }) !== null
  // Held here, not in the menu: closing and reopening it must not free the item while the request is out.
  const { signOut, pending } = useSignOut()
  const [open, setOpen] = useState(false)
  const [shownAt, setShownAt] = useState(key)
  if (shownAt !== key) {
    setShownAt(key)
    setOpen(false)
  }
  const bottom = variant === 'bottom'

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        aria-current={active ? 'page' : undefined}
        className={
          bottom
            ? cn(BOTTOM_ITEM_CLASS, 'w-full', active && BOTTOM_ITEM_ACTIVE_CLASS)
            : cn(TOP_ITEM_CLASS, active && TOP_ITEM_ACTIVE_CLASS)
        }
      >
        <span className="inline-flex h-7 items-center justify-center">
          <MyAvatar size={28} />
        </span>
        <span data-slot="nav-label">{t('nav.profile')}</span>
        {!bottom && active ? <ActiveBar /> : null}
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
