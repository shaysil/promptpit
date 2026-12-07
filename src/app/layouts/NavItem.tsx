import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { NavConfigItem } from './nav-config'

export type NavVariant = 'bottom' | 'rail' | 'side'

// SPEC §7.4. Tab bar: 11.5 labels, 500 (active 600), muted to violet. Desktop rows: 46 px pills, 15.5, 500 (active 600) on `--brand-soft`.
const BASE = 'relative flex items-center transition-colors'
const VARIANT: Record<NavVariant, string> = {
  bottom: 'h-full flex-col justify-center gap-[3px] text-tab-label font-medium text-muted-foreground',
  rail: 'size-11 justify-center rounded-pill text-muted-foreground hover:bg-surface',
  side: 'h-[46px] gap-3 rounded-pill px-3.5 text-name font-medium text-ink hover:bg-surface',
}
const ACTIVE: Record<NavVariant, string> = {
  bottom: 'font-semibold text-nav-on',
  rail: 'bg-brand-soft text-nav-on hover:bg-brand-soft',
  side: 'bg-brand-soft font-semibold text-nav-on hover:bg-brand-soft',
}
const ICON: Record<NavVariant, string> = {
  bottom: 'size-[23px]',
  rail: 'size-[22px]',
  side: 'size-[22px]',
}

interface NavItemProps {
  item: NavConfigItem
  variant: NavVariant
  /** Unread count for the badge (brand). 0 or undefined hides it. */
  badge?: number
}

export function NavItem({ item, variant, badge = 0 }: NavItemProps) {
  const { t } = useTranslation()
  const label = t(`nav.${item.id}`)
  const Icon = item.icon
  const showLabel = variant !== 'rail'
  const srLabel = badge > 0 ? t('nav.alertsUnread', { label, count: badge }) : undefined
  // The desktop row carries the badge at its inline-end; the tab bar and the rail pin it to the icon.
  const badgeInRow = variant === 'side'

  const badgeEl =
    badge > 0 ? (
      <Badge
        variant="brand"
        className={cn(
          'h-[18px] min-w-[18px] px-[5px] text-tab-label font-bold',
          badgeInRow ? 'ms-auto h-5 min-w-5 px-1.5 text-meta' : 'absolute -top-1.5 start-3',
        )}
      >
        <span aria-hidden>{badge > 99 ? '99+' : badge}</span>
      </Badge>
    ) : null

  return (
    <NavLink
      to={item.to}
      end={item.end}
      title={variant === 'rail' ? label : undefined}
      className={({ isActive }) => cn(BASE, VARIANT[variant], isActive && ACTIVE[variant])}
    >
      {({ isActive }) => (
        <>
          <span className="relative inline-flex">
            <Icon
              className={cn(
                ICON[variant],
                isActive && (item.fillWhenActive ? 'fill-current' : 'stroke-[2.75]'),
                isActive && item.openLastPath && '[&>path:last-child]:fill-none',
              )}
              aria-hidden
            />
            {badgeInRow ? null : badgeEl}
          </span>
          {/* With a badge the whole name is one translated string ("Alerts, 3 unread alerts"). */}
          {showLabel ? <span aria-hidden={srLabel ? true : undefined}>{label}</span> : null}
          {badgeInRow ? badgeEl : null}
          {!showLabel || srLabel ? <span className="sr-only">{srLabel ?? label}</span> : null}
        </>
      )}
    </NavLink>
  )
}
