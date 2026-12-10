import { useTranslation } from 'react-i18next'
import { NavItem } from './NavItem'
import { NAV_ITEMS } from './nav-config'
import { ProfileMenu } from './ProfileMenu'
import { useUnreadAlerts } from './useUnreadAlerts'

/** Phone tab bar (< 640 px, SPEC §7.4): 64 px `--panel`, 1 px top `--line`, five labelled items, an upward card shadow. */
export function BottomNav() {
  const { t } = useTranslation()
  const unread = useUnreadAlerts()
  return (
    <nav
      aria-label={t('app.mainNavigation')}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel shadow-tabbar pb-[env(safe-area-inset-bottom)]"
    >
      {/* The items plus the 1 px border make the 64 px bar (--tabbar-h). */}
      <ul className="grid h-[calc(var(--tabbar-h)-1px)] grid-cols-5">
        {NAV_ITEMS.map((item) => (
          <li key={item.id} className="contents">
            {item.id === 'profile' ? (
              <ProfileMenu variant="bottom" />
            ) : (
              <NavItem item={item} variant="bottom" badge={item.id === 'alerts' ? unread : 0} />
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}
