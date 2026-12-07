import type { MouseEvent } from 'react'
import { NavLink, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { MyAvatar } from './MyAvatar'
import type { NavConfigItem } from './nav-config'

export type NavVariant = 'bottom' | 'top'

// SPEC §7.4. Tab bar: 12 px labels, 500 (active 600), muted to violet. Top bar: 44 px text pills, 14 px, 500 (active 600) on `--brand-soft`.
const BASE = 'relative flex items-center transition-colors'
const VARIANT: Record<NavVariant, string> = {
  bottom: 'h-full flex-col justify-center gap-[3px] text-small text-muted-foreground',
  top: 'h-11 gap-2 rounded-pill px-3 text-label font-medium whitespace-nowrap text-ink hover:bg-surface lg:px-4',
}
const ACTIVE: Record<NavVariant, string> = {
  bottom: 'font-semibold text-nav-on',
  top: 'bg-brand-soft font-semibold text-nav-on hover:bg-brand-soft',
}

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
  const srLabel = badge > 0 ? t('nav.alertsUnread', { label, count: badge }) : undefined

  // SPEC §6.1: Home (the Feed tab) on the home screen scrolls to the top and leaves the URL (tab, filter) alone.
  const onClick = (e: MouseEvent) => {
    if (item.to !== '/' || pathname !== '/') return
    // A modified click opens a new tab or window, as on any link.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    window.scrollTo({ top: 0 })
  }

  // The tab bar pins the badge to the icon; the top bar has it after the label.
  const badgeEl =
    badge > 0 ? (
      <Badge
        variant="brand"
        className={cn('h-[18px] min-w-[18px] px-[5px] text-small font-semibold', bottom && 'absolute -top-1.5 start-3')}
      >
        <span aria-hidden>{badge > 99 ? '99+' : badge}</span>
      </Badge>
    ) : null

  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onClick}
      className={({ isActive }) => cn(BASE, VARIANT[variant], isActive && ACTIVE[variant])}
    >
      {({ isActive }) => (
        <>
          {bottom ? (
            // One 28 px box for icons and the avatar, so the five labels share a baseline.
            <span className="relative inline-flex h-7 items-center">
              {item.id === 'profile' ? (
                <MyAvatar size={28} />
              ) : (
                <Icon
                  className={cn(
                    'size-[23px]',
                    isActive && (item.fillWhenActive ? 'fill-current' : 'stroke-[2.75]'),
                    isActive && item.openLastPath && '[&>path:last-child]:fill-none',
                  )}
                  aria-hidden
                />
              )}
              {badgeEl}
            </span>
          ) : null}
          {/* With a badge the whole name is one translated string ("Alerts, 3 unread alerts"). */}
          <span aria-hidden={srLabel ? true : undefined}>{label}</span>
          {bottom ? null : badgeEl}
          {srLabel ? <span className="sr-only">{srLabel}</span> : null}
        </>
      )}
    </NavLink>
  )
}
