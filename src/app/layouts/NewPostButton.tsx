import { PlusIcon } from 'lucide-react'
import { useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useOverlay } from '../overlay'

const COMPOSE_PATH = '/compose'

/**
 * The primary New post button of the top bar (from 640 px); it opens the compose overlay. Never shown inside the
 * composer (`/compose`). It stays mounted behind an overlay, so the dialog gives focus back to it on close, but it
 * never opens the dialog a second time. The phone has no New post button: its Post tab links to `/compose` (SPEC §6.1).
 */
export function NewPostButton() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const { overlay, open } = useOverlay()

  if (pathname === COMPOSE_PATH) return null

  const onClick = () => {
    if (overlay?.view === 'compose') return
    open({ view: 'compose' })
  }
  return (
    <Button aria-haspopup="dialog" onClick={onClick} className="gap-1.5 px-4">
      <PlusIcon className="size-4" strokeWidth={2.6} aria-hidden />
      {t('nav.newPost')}
    </Button>
  )
}
