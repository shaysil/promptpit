import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { MessagesPopover } from '@/features/chat-dock/DockListPopover'
import { onMessagesPages } from '@/features/chat-dock/dock-state'
import { useThreeColumns } from '../useBreakpoint'
import { NavItem } from './NavItem'
import { NAV_ITEMS } from './nav-config'
import { PostButton } from './PostButton'
import { ProfileMenu } from './ProfileMenu'
import { useNavBadges } from './useNavBadges'
import { Wordmark } from './Wordmark'

/**
 * The one top bar from 640 px (SPEC §6.1, NETWORK §2): the mark and wordmark at the inline-start; at the inline-end
 * the same seven items as the phone tab bar (Feed, People, Messages, Market, Post, Alerts, Profile). Its row is as wide as the page
 * (max 1176 px, 24 px padding).
 */
export function TopBar() {
  const { t } = useTranslation()
  const badges = useNavBadges()
  // From 1120 px, off the chat pages, Messages opens the list of chats of the dock (RC-spec §3); elsewhere it is the link.
  const columns = useThreeColumns()
  const { pathname } = useLocation()
  const popover = columns && !onMessagesPages(pathname)
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel">
      <div className="mx-auto flex h-[60px] w-full max-w-[1176px] items-center justify-between gap-2 px-6 md:gap-6">
        <Wordmark />
        <nav aria-label={t('app.mainNavigation')} className="h-full">
          <ul className="flex h-full items-stretch">
            {NAV_ITEMS.map((item) => (
              <li key={item.id} className="flex">
                {item.id === 'post' ? (
                  <PostButton />
                ) : item.id === 'profile' ? (
                  <ProfileMenu variant="top" />
                ) : item.id === 'messages' && popover ? (
                  <MessagesPopover />
                ) : (
                  <NavItem item={item} variant="top" badge={badges[item.id] ?? 0} />
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  )
}
