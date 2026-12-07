import { BellIcon, HouseIcon, UserIcon, UsersIcon, type LucideIcon } from 'lucide-react'

export type NavId = 'feed' | 'people' | 'alerts' | 'profile'

export interface NavConfigItem {
  id: NavId
  to: string
  icon: LucideIcon
  /** Exact-match the route (Feed is `/`). */
  end?: boolean
  /** Lucide has no filled variants: the active icon is filled with `currentColor` (SPEC §7.4). Icons made of open strokes get a heavier stroke instead. */
  fillWhenActive: boolean
  /** The last SVG path is a detached stroke (the bell's clapper): fill the rest, leave that one open. */
  openLastPath?: boolean
}

/** The signed-in user's own profile until the data layer exists (M2): `/u/me`. */
export const MY_PROFILE_PATH = '/u/me'

/** SPEC §6.1 order: Feed, People, Alerts, Profile. New post is a separate button (NewPostButton), not a tab. */
export const NAV_ITEMS: readonly NavConfigItem[] = [
  { id: 'feed', to: '/', icon: HouseIcon, end: true, fillWhenActive: true },
  { id: 'people', to: '/people', icon: UsersIcon, fillWhenActive: false },
  { id: 'alerts', to: '/alerts', icon: BellIcon, fillWhenActive: true, openLastPath: true },
  { id: 'profile', to: MY_PROFILE_PATH, icon: UserIcon, fillWhenActive: true },
]
