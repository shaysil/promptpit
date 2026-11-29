import { useTranslation } from 'react-i18next'
import { useOverlay } from '../overlay'
import { CurrentUserLink } from './CurrentUserLink'
import { NavItem } from './NavItem'
import { NAV_ITEMS } from './nav-config'
import { Wordmark } from './Wordmark'
import { useUnreadAlerts } from './useUnreadAlerts'

/** Desktop left column (>= 1024 px): wordmark, labelled nav items, current user. */
export function SideNav() {
  const { t } = useTranslation()
  const { open } = useOverlay()
  const unread = useUnreadAlerts()
  return (
    <nav
      aria-label={t('app.mainNavigation')}
      className="sticky top-0 flex h-dvh w-56 shrink-0 flex-col gap-4 border-e border-line bg-panel px-3 py-3"
    >
      <Wordmark className="self-start px-3" />
      <ul className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <li key={item.id}>
            <NavItem
              item={item}
              variant="side"
              badge={item.id === 'alerts' ? unread : 0}
              onActivate={item.id === 'post' ? () => open({ view: 'compose' }) : undefined}
            />
          </li>
        ))}
      </ul>
      <CurrentUserLink showName className="mt-auto" />
    </nav>
  )
}
