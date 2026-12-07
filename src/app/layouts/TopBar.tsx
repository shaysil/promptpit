import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'
import { MyAvatar } from './MyAvatar'
import { NavItem } from './NavItem'
import { NewPostButton } from './NewPostButton'
import { MY_PROFILE_PATH, TOP_BAR_ITEMS } from './nav-config'
import { useUnreadAlerts } from './useUnreadAlerts'
import { Wordmark } from './Wordmark'

/**
 * The one top bar from 640 px (SPEC §6.1): wordmark; Home, People and Alerts; at the inline-end New post and the
 * user's avatar, which opens Profile. Its row is as wide as the content (max 1184 px).
 */
export function TopBar() {
  const { t } = useTranslation()
  const unread = useUnreadAlerts()
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel">
      <div className="mx-auto flex h-16 w-full max-w-[1184px] items-center gap-3 px-4 lg:gap-7 lg:px-6">
        <Wordmark />
        <nav aria-label={t('app.mainNavigation')}>
          <ul className="flex items-center gap-1">
            {TOP_BAR_ITEMS.map((item) => (
              <li key={item.id}>
                <NavItem item={item} variant="top" badge={item.id === 'alerts' ? unread : 0} />
              </li>
            ))}
          </ul>
        </nav>
        <div className="ms-auto flex items-center gap-3">
          <NewPostButton />
          <NavLink
            to={MY_PROFILE_PATH}
            aria-label={t('nav.profile')}
            title={t('nav.profile')}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-pill"
          >
            {({ isActive }) => (
              <MyAvatar size={38} className={isActive ? 'ring-2 ring-brand-mark ring-offset-2 ring-offset-panel' : undefined} />
            )}
          </NavLink>
        </div>
      </div>
    </header>
  )
}
