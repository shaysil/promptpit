import { BellIcon, CirclePlusIcon, HouseIcon, MessageCircleIcon, StoreIcon, UserIcon, UsersIcon, type LucideIcon } from 'lucide-react'

export type NavId = 'feed' | 'people' | 'messages' | 'market' | 'post' | 'alerts' | 'profile'

export interface NavConfigItem {
  id: NavId
  to: string
  icon: LucideIcon
  /** Exact-match the route (Feed is `/`). */
  end?: boolean
  /** Phone tab bar only. Lucide has no filled variants: the active icon is filled with `currentColor` (SPEC §7.4). Icons made of open strokes get a heavier stroke instead. Not for Profile, which shows the avatar. */
  fillWhenActive?: boolean
  /** The last SVG path is a detached stroke (the bell's clapper): fill the rest, leave that one open. */
  openLastPath?: boolean
  /** The i18n key of the accessible name when the item has a badge (`{{label}}`, `{{count}}`). Alerts by default. */
  badgeKey?: 'nav.alertsUnread' | 'nav.messagesBadge'
}

/** The signed-in person's own profile, whatever their handle. */
const MY_PROFILE_PATH = '/u/me'

/**
 * The seven items of the top bar (from 640 px) and of the phone tab bar (SPEC §6.1, NETWORK §2, RC-spec §1, MK-spec §6): Feed,
 * People, Messages, Market, Post, Alerts, Profile. On phones Post links to the full-screen composer (`/compose`); in the top bar it is a button that
 * opens the composer dialog. Profile is not a link: `ProfileMenu` shows the avatar and opens a menu, and takes its
 * `to` (My profile) and `icon` (the menu item's) from this entry, so it has no `fillWhenActive`.
 */
export const NAV_ITEMS: readonly NavConfigItem[] = [
  { id: 'feed', to: '/', icon: HouseIcon, end: true, fillWhenActive: true },
  { id: 'people', to: '/people', icon: UsersIcon, fillWhenActive: false },
  { id: 'messages', to: '/messages', icon: MessageCircleIcon, fillWhenActive: true, badgeKey: 'nav.messagesBadge' },
  { id: 'market', to: '/market', icon: StoreIcon, fillWhenActive: false },
  { id: 'post', to: '/compose', icon: CirclePlusIcon, fillWhenActive: false },
  { id: 'alerts', to: '/alerts', icon: BellIcon, fillWhenActive: true, openLastPath: true, badgeKey: 'nav.alertsUnread' },
  { id: 'profile', to: MY_PROFILE_PATH, icon: UserIcon },
]
