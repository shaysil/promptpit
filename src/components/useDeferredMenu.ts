import { useEffect, useRef, useState, type ComponentType, type FocusEvent, type PointerEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { prefetch, whenIdle } from '@/lib/deferred'
import { toast } from '@/lib/toast'
import { useDeferredModule } from '@/lib/useDeferred'
import { hintFromClick, hintFromKey, type MenuOpenHint } from './menu-open'

/**
 * The plain button of a menu that loads on first touch (SPEC §10.2). Until the menu's module has arrived the button
 * stays where it is (keeping focus) and is `aria-busy` once pressed; then `Popup` is set and the caller renders it, with
 * `hint` for where focus goes. A press still waiting is dropped when the page changes, on Escape, or when focus moves on. If the module cannot load, the button is plain again and a toast says so; the next press
 * tries again. The code is also fetched when the page is idle and when the button is touched or focused.
 */
export function useDeferredMenu<P>(load: () => Promise<{ default: ComponentType<P> }>) {
  const { t } = useTranslation()
  const [hint, setHint] = useState<MenuOpenHint>()
  const { module, loading, request, cancel } = useDeferredModule(load, () => toast.error(t('common.actionFailed')))
  // A press that is still waiting for the code is dropped when the person goes elsewhere: another page, Escape, or focus
  // on another element. The menu then does not open late, over something else.
  const { key } = useLocation()
  useEffect(cancel, [key, cancel])
  useEffect(() => whenIdle(() => prefetch(load)), [load])
  // A tap or click anywhere else while the press waits drops it (a phone has no blur for a tap on empty space).
  const button = useRef<Element | null>(null)
  useEffect(() => {
    if (!loading) return
    const away = (event: Event) => {
      if (!button.current?.contains(event.target as Node)) cancel()
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [loading, cancel])
  const open = (next: MenuOpenHint) => {
    setHint(next)
    request()
  }
  const plainProps = {
    'aria-haspopup': 'menu',
    'aria-expanded': false,
    'aria-busy': loading || undefined,
    onPointerEnter: () => prefetch(load),
    onFocus: () => prefetch(load),
    onPointerDown: (event: PointerEvent) => {
      button.current = event.currentTarget as Element
      prefetch(load)
    },
    onBlur: (event: FocusEvent) => {
      if (loading && event.relatedTarget) cancel()
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (loading) cancel()
        return
      }
      const key = hintFromKey(event)
      if (!key) return
      event.preventDefault()
      open(key)
    },
    onClick: (event: MouseEvent) => open(hintFromClick(event)),
  } as const
  return { Popup: module?.default, hint, plainProps }
}
