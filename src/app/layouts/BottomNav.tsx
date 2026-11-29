import { useTranslation } from 'react-i18next'
import { NavItem } from './NavItem'
import { NAV_ITEMS } from './nav-config'
import { useUnreadAlerts } from './useUnreadAlerts'

/** Phone navigation (< 640 px): five equal items, Post goes to the full-screen /compose. */
export function BottomNav() {
  const { t } = useTranslation()
  const unread = useUnreadAlerts()
  return (
    <nav
      aria-label={t('app.mainNavigation')}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="grid grid-cols-5">
        {NAV_ITEMS.map((item) => (
          <li key={item.id} className="contents">
            <NavItem item={item} variant="bottom" badge={item.id === 'alerts' ? unread : 0} />
          </li>
        ))}
      </ul>
    </nav>
  )
}
