import { PlusIcon } from 'lucide-react'
import { useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useOverlay } from '../overlay'

/**
 * `rail`: the tablet's icon-only violet (primary) circle. `side`: the desktop's labelled violet pill. Both open the
 * compose overlay. The phone has no New post button: its tab bar's middle item, Post, links to the full-screen
 * `/compose` (SPEC §6.1; the Community look has no floating button).
 */
export type NewPostVariant = 'rail' | 'side'

const COMPOSE_PATH = '/compose'

/**
 * The New post entry of the tablet rail and the desktop side nav. Never shown inside the composer (`/compose`). The
 * buttons stay mounted behind an overlay, so the dialog gives focus back to them on close, but they never open the
 * dialog a second time.
 */
export function NewPostButton({ variant, className }: { variant: NewPostVariant; className?: string }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const { overlay, open } = useOverlay()
  const label = t('nav.newPost')

  if (pathname === COMPOSE_PATH) return null

  const onClick = () => {
    if (overlay?.view === 'compose') return
    open({ view: 'compose' })
  }
  if (variant === 'rail') {
    return (
      <Button size="icon" aria-label={label} title={label} aria-haspopup="dialog" onClick={onClick} className={className}>
        <PlusIcon className="size-[22px]" strokeWidth={2.6} aria-hidden />
      </Button>
    )
  }
  return (
    <Button size="lg" aria-haspopup="dialog" onClick={onClick} className={cn('w-full', className)}>
      <PlusIcon className="size-5" strokeWidth={2.6} aria-hidden />
      {label}
    </Button>
  )
}
