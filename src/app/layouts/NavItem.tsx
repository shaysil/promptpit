import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { NavConfigItem } from './nav-config'

export type NavVariant = 'bottom' | 'rail' | 'side'

const BASE = 'relative flex items-center font-semibold text-muted-foreground transition-colors'
const VARIANT: Record<NavVariant, string> = {
  bottom: 'min-h-14 flex-col justify-center gap-0.5 text-xs',
  rail: 'size-11 justify-center rounded-control hover:bg-line/50',
  side: 'min-h-11 gap-3 rounded-control px-3 text-base wdth-108 hover:bg-line/50',
}
const ACTIVE: Record<NavVariant, string> = {
  bottom: 'text-nav-on',
  rail: 'bg-line/50 text-nav-on',
  side: 'bg-line/50 text-nav-on',
}

interface NavItemProps {
  item: NavConfigItem
  variant: NavVariant
  /** Unread count for the badge (signal yellow). 0 or undefined hides it. */
  badge?: number
  /** When set, the item is a button (Post opens the compose overlay on tablet and desktop). */
  onActivate?: () => void
}

export function NavItem({ item, variant, badge = 0, onActivate }: NavItemProps) {
  const { t } = useTranslation()
  const label = t(`nav.${item.id}`)
  const Icon = item.icon
  const showLabel = variant !== 'rail'
  const srLabel = badge > 0 ? t('nav.alertsUnread', { label, count: badge }) : undefined

  const content = (
    <>
      <span className="relative inline-flex">
        <Icon className="size-5.5" aria-hidden />
        {badge > 0 ? (
          <Badge
            variant="signal"
            className="absolute -top-2 start-full -ms-2 h-4.5 min-w-4.5 rounded-full px-1 text-[11px] font-extrabold"
          >
            <span aria-hidden>{badge > 99 ? '99+' : badge}</span>
          </Badge>
        ) : null}
      </span>
      {/* With a badge the whole name is one translated string ("Alerts, 3 unread alerts"). */}
      {showLabel ? <span aria-hidden={srLabel ? true : undefined}>{label}</span> : null}
      {!showLabel || srLabel ? <span className="sr-only">{srLabel ?? label}</span> : null}
    </>
  )

  if (onActivate) {
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        title={variant === 'rail' ? label : undefined}
        onClick={onActivate}
        className={cn(BASE, VARIANT[variant], 'cursor-pointer')}
      >
        {content}
      </button>
    )
  }

  return (
    <NavLink
      to={item.to}
      end={item.end}
      title={variant === 'rail' ? label : undefined}
      className={({ isActive }) => cn(BASE, VARIANT[variant], isActive && ACTIVE[variant])}
    >
      {content}
    </NavLink>
  )
}
