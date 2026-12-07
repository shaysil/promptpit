import { BellIcon, CirclePlusIcon, HouseIcon, UserIcon, UsersIcon, type LucideIcon } from 'lucide-react'

export type NavId = 'feed' | 'people' | 'post' | 'alerts' | 'profile'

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

const FEED: NavConfigItem = { id: 'feed', to: '/', icon: HouseIcon, end: true, fillWhenActive: true }
const PEOPLE: NavConfigItem = { id: 'people', to: '/people', icon: UsersIcon, fillWhenActive: false }
const ALERTS: NavConfigItem = { id: 'alerts', to: '/alerts', icon: BellIcon, fillWhenActive: true, openLastPath: true }
const PROFILE: NavConfigItem = { id: 'profile', to: MY_PROFILE_PATH, icon: UserIcon, fillWhenActive: true }

/** The tablet rail and the desktop nav (SPEC §6.1): Feed, People, Alerts, Profile. New post is a button there (NewPostButton), not an item. */
export const NAV_ITEMS: readonly NavConfigItem[] = [FEED, PEOPLE, ALERTS, PROFILE]

/** The phone tab bar (SPEC §6.1, §7.4, the Community look): Feed, People, Post, Alerts, Profile. Post, in the middle, opens the full-screen composer (`/compose`). */
export const PHONE_TABS: readonly NavConfigItem[] = [
  FEED,
  PEOPLE,
  { id: 'post', to: '/compose', icon: CirclePlusIcon, fillWhenActive: false },
  ALERTS,
  PROFILE,
]
