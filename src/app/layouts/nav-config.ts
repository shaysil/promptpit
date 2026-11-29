import { BellIcon, HouseIcon, PlusIcon, UserIcon, UsersIcon, type LucideIcon } from 'lucide-react'

export type NavId = 'feed' | 'people' | 'post' | 'alerts' | 'profile'

export interface NavConfigItem {
  id: NavId
  to: string
  icon: LucideIcon
  /** Exact-match the route (Feed is `/`). */
  end?: boolean
}

/** The signed-in user's own profile until the data layer exists (M2): `/u/me`. */
export const MY_PROFILE_PATH = '/u/me'

/** SPEC §6.1 order: Feed, People, Post, Alerts, Profile. */
export const NAV_ITEMS: readonly NavConfigItem[] = [
  { id: 'feed', to: '/', icon: HouseIcon, end: true },
  { id: 'people', to: '/people', icon: UsersIcon },
  { id: 'post', to: '/compose', icon: PlusIcon },
  { id: 'alerts', to: '/alerts', icon: BellIcon },
  { id: 'profile', to: MY_PROFILE_PATH, icon: UserIcon },
]
