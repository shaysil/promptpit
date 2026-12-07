import { PlusIcon } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useOverlay } from '../overlay'
import { overlayRegistry } from '../overlay-registry'

/**
 * `floating`: the phone's 56 px accent circle above the tab bar (SPEC §6.1, §7.4); a link to the full-screen /compose.
 * `rail`: the tablet's icon-only accent circle. `side`: the desktop's labelled accent pill. Both open the compose overlay.
 */
export type NewPostVariant = 'floating' | 'rail' | 'side'

const COMPOSE_PATH = '/compose'

/**
 * The New post entry. Never shown inside the composer (`/compose`); the floating one also hides behind any
 * overlay (the compose dialog or a viewer). The rail and desktop buttons stay mounted behind an overlay, so the
 * dialog gives focus back to them on close, but they never open the dialog a second time.
 */
export function NewPostButton({ variant, className }: { variant: NewPostVariant; className?: string }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const { overlay, open } = useOverlay()
  const label = t('nav.newPost')

  if (pathname === COMPOSE_PATH) return null
  if (variant === 'floating') {
    // Only an overlay that renders hides it; an unknown ?view= shows nothing, so the button stays.
    if (overlay && overlayRegistry[overlay.view]) return null
    return (
      <Link
        to={COMPOSE_PATH}
        aria-label={label}
        className={cn(
          // 16 px from the inline-end edge, 4 px above the 64 px tab bar (the mockup), clear of the home indicator.
          'fixed end-[var(--fab-inset)] bottom-[calc(var(--tabbar-h)+var(--fab-gap)+env(safe-area-inset-bottom))] z-40 flex size-[var(--fab-size)] items-center justify-center rounded-pill bg-brand text-brand-foreground shadow-fab transition-colors hover:bg-brand/90',
          className,
        )}
      >
        <PlusIcon className="size-[26px]" strokeWidth={2.6} aria-hidden />
      </Link>
    )
  }

  const onClick = () => {
    if (overlay?.view === 'compose') return
    open({ view: 'compose' })
  }
  if (variant === 'rail') {
    return (
      <Button variant="accent" size="icon" aria-label={label} title={label} aria-haspopup="dialog" onClick={onClick} className={className}>
        <PlusIcon className="size-[22px]" strokeWidth={2.6} aria-hidden />
      </Button>
    )
  }
  return (
    <Button variant="accent" size="lg" aria-haspopup="dialog" onClick={onClick} className={cn('w-full', className)}>
      <PlusIcon className="size-5" strokeWidth={2.6} aria-hidden />
      {label}
    </Button>
  )
}
