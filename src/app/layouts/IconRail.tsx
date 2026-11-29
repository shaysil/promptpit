import { useTranslation } from 'react-i18next'
import { useOverlay } from '../overlay'
import { CurrentUserLink } from './CurrentUserLink'
import { NavItem } from './NavItem'
import { NAV_ITEMS } from './nav-config'
import { useUnreadAlerts } from './useUnreadAlerts'

/** Tablet navigation (640-1023 px): a start-edge rail with the same five items; Post opens the compose overlay. */
export function IconRail() {
  const { t } = useTranslation()
  const { open } = useOverlay()
  const unread = useUnreadAlerts()
  return (
    <nav
      aria-label={t('app.mainNavigation')}
      className="sticky top-0 flex h-dvh w-16 shrink-0 flex-col items-center gap-1 border-e border-line bg-panel py-3"
    >
      <ul className="flex flex-col items-center gap-1">
        {NAV_ITEMS.map((item) => (
          <li key={item.id}>
            <NavItem
              item={item}
              variant="rail"
              badge={item.id === 'alerts' ? unread : 0}
              onActivate={item.id === 'post' ? () => open({ view: 'compose' }) : undefined}
            />
          </li>
        ))}
      </ul>
      <CurrentUserLink className="mt-auto" />
    </nav>
  )
}
