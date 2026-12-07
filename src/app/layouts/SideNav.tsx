import { useTranslation } from 'react-i18next'
import { CurrentUserLink } from './CurrentUserLink'
import { NavItem } from './NavItem'
import { NewPostButton } from './NewPostButton'
import { NAV_ITEMS } from './nav-config'
import { Wordmark } from './Wordmark'
import { useUnreadAlerts } from './useUnreadAlerts'

/** Desktop left column (>= 1024 px, SPEC §7.4): wordmark, pill nav rows, an accent New post button, the current user. */
export function SideNav() {
  const { t } = useTranslation()
  const unread = useUnreadAlerts()
  return (
    <nav
      aria-label={t('app.mainNavigation')}
      className="sticky top-0 flex h-dvh w-58 shrink-0 flex-col gap-1 bg-panel px-3.5 py-5"
    >
      <Wordmark className="mb-4 self-start px-2.5" />
      <ul className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <li key={item.id}>
            <NavItem item={item} variant="side" badge={item.id === 'alerts' ? unread : 0} />
          </li>
        ))}
      </ul>
      <NewPostButton variant="side" className="mt-3.5" />
      <CurrentUserLink showName className="mt-4.5" />
    </nav>
  )
}
