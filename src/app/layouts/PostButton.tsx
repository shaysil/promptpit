import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { useOverlay } from '../overlay'
import { NAV_ITEMS } from './nav-config'
import { TOP_ICON_CLASS, TOP_ITEM_CLASS } from './NavItem'

const POST = NAV_ITEMS.find((item) => item.id === 'post')!

/**
 * The Post item of the top bar (from 640 px, NETWORK §2): the same icon-over-label item as its neighbours, a button
 * that opens the compose dialog. It stays mounted behind an overlay, so the dialog gives focus back to it on close,
 * but it never opens the dialog a second time. The phone's Post tab links to `/compose` instead (SPEC §6.1).
 */
export function PostButton() {
  const { t } = useTranslation()
  const { overlay, open } = useOverlay()
  const Icon = POST.icon

  const onClick = () => {
    if (overlay?.view === 'compose') return
    open({ view: 'compose' })
  }
  return (
    <button type="button" aria-haspopup="dialog" onClick={onClick} className={cn(TOP_ITEM_CLASS)}>
      <span className="inline-flex h-7 items-center justify-center">
        <Icon className={TOP_ICON_CLASS} aria-hidden />
      </span>
      <span data-slot="nav-label">{t('nav.post')}</span>
    </button>
  )
}
