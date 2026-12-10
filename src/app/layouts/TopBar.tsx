import { useTranslation } from 'react-i18next'
import { NavItem } from './NavItem'
import { NAV_ITEMS } from './nav-config'
import { PostButton } from './PostButton'
import { ProfileMenu } from './ProfileMenu'
import { useUnreadAlerts } from './useUnreadAlerts'
import { Wordmark } from './Wordmark'

/**
 * The one top bar from 640 px (SPEC §6.1, NETWORK §2): the mark and wordmark at the inline-start; at the inline-end
 * the same five items as the phone tab bar (Feed, People, Post, Alerts, Profile). Its row is as wide as the page
 * (max 1176 px, 24 px padding).
 */
export function TopBar() {
  const { t } = useTranslation()
  const unread = useUnreadAlerts()
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel">
      <div className="mx-auto flex h-[60px] w-full max-w-[1176px] items-center justify-between gap-6 px-6">
        <Wordmark />
        <nav aria-label={t('app.mainNavigation')} className="h-full">
          <ul className="flex h-full items-stretch">
            {NAV_ITEMS.map((item) => (
              <li key={item.id} className="flex">
                {item.id === 'post' ? (
                  <PostButton />
                ) : item.id === 'profile' ? (
                  <ProfileMenu variant="top" />
                ) : (
                  <NavItem item={item} variant="top" badge={item.id === 'alerts' ? unread : 0} />
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  )
}
