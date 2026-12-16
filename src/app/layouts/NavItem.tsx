import { NavLink, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { NavConfigItem } from './nav-config'
import { scrollTopIfHome } from './scrollHome'

export type NavVariant = 'bottom' | 'top'

/**
 * The top bar item (NETWORK §2): a 22 px icon over a 12 px label, at least 60 by 60 px below 768 px (seven items fit a 640 px bar: MK-spec §6) and 76 by 60 px from 768 px, muted. The active one is
 * `--brand-text` at 600 with a 2 px `--brand-mark` bar at the bottom. Shared with the Post button.
 */
export const TOP_ITEM_CLASS =
  'relative flex h-[60px] min-w-[60px] flex-col items-center justify-center gap-1 px-1 md:min-w-[76px] md:px-2 text-small text-muted-foreground transition-colors hover:text-ink'
export const TOP_ITEM_ACTIVE_CLASS = 'font-semibold text-brand-text hover:text-brand-text'
export const TOP_ICON_CLASS = 'size-[22px]'

/** The 2 px bar under the active top bar item. */
export function ActiveBar() {
  return <span data-slot="nav-active-bar" aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-mark" />
}

// SPEC §7.4, MK-spec §6. Tab bar: 11 px labels (`text-tab`; seven tabs share 390 px, and "Messages" at 12 px is wider than its 55.7 px column), 500 (active 600), muted to violet. Shared with the Profile menu.
export const BOTTOM_ITEM_CLASS =
  'relative flex h-full flex-col items-center justify-center gap-[3px] text-tab text-muted-foreground transition-colors'
export const BOTTOM_ITEM_ACTIVE_CLASS = 'font-semibold text-nav-on'

interface NavItemProps {
  item: NavConfigItem
  variant: NavVariant
  /** Unread count for the badge (brand). 0 or undefined hides it. */
  badge?: number
}

export function NavItem({ item, variant, badge = 0 }: NavItemProps) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const label = t(`nav.${item.id}`)
  const Icon = item.icon
  const bottom = variant === 'bottom'
  const srLabel = badge > 0 ? t(item.badgeKey ?? 'nav.alertsUnread', { label, count: badge }) : undefined

  // Both bars pin the badge to the icon's top corner.
  const badgeEl =
    badge > 0 ? (
      <Badge
        variant="brand"
        className={cn(
          'absolute h-[18px] min-w-[18px] px-[5px] text-small font-semibold',
          bottom ? '-top-1.5 start-3' : '-top-[5px] -end-[9px]',
        )}
      >
        <span aria-hidden>{badge > 99 ? '99+' : badge}</span>
      </Badge>
    ) : null

  return (
    <NavLink
      to={item.to}
      data-slot={item.id === 'messages' ? 'nav-messages' : undefined}
      end={item.end}
      onClick={item.to === '/' ? (e) => scrollTopIfHome(e, pathname) : undefined}
      className={({ isActive }) =>
        bottom ? cn(BOTTOM_ITEM_CLASS, isActive && BOTTOM_ITEM_ACTIVE_CLASS) : cn(TOP_ITEM_CLASS, isActive && TOP_ITEM_ACTIVE_CLASS)
      }
    >
      {({ isActive }) => (
        <>
          {/* One 28 px box for icons (and the Profile menu's avatar), so the seven labels share a baseline. */}
          <span className={cn('relative inline-flex items-center', bottom ? 'h-7' : 'h-7 justify-center')}>
            <Icon
              className={cn(
                bottom ? 'size-[23px]' : TOP_ICON_CLASS,
                bottom && isActive && (item.fillWhenActive ? 'fill-current' : 'stroke-[2.75]'),
                bottom && isActive && item.openLastPath && '[&>path:last-child]:fill-none',
              )}
              aria-hidden
            />
            {badgeEl}
          </span>
          {/* With a badge the whole name is one translated string ("Alerts, 3 unread alerts"). */}
          <span data-slot="nav-label" aria-hidden={srLabel ? true : undefined}>{label}</span>
          {srLabel ? <span className="sr-only">{srLabel}</span> : null}
          {!bottom && isActive ? <ActiveBar /> : null}
        </>
      )}
    </NavLink>
  )
}
