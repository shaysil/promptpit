import { useEffect, useState, type ComponentType, type KeyboardEvent, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { prefetch, whenIdle } from '@/lib/deferred'
import { toast } from '@/lib/toast'
import { useDeferredModule } from '@/lib/useDeferred'
import { hintFromClick, hintFromKey, type MenuOpenHint } from './menu-open'

/**
 * The plain button of a menu that loads on first touch (SPEC §10.2). Until the menu's module has arrived the button
 * stays where it is (keeping focus) and is `aria-busy` once pressed; then `Popup` is set and the caller renders it, with
 * `hint` for where focus goes. If the module cannot load, the button is plain again and a toast says so; the next press
 * tries again. The code is also fetched when the page is idle and when the button is touched or focused.
 */
export function useDeferredMenu<P>(load: () => Promise<{ default: ComponentType<P> }>) {
  const { t } = useTranslation()
  const [hint, setHint] = useState<MenuOpenHint>()
  const { module, loading, request } = useDeferredModule(load, () => toast.error(t('common.actionFailed')))
  useEffect(() => whenIdle(() => prefetch(load)), [load])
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
    onPointerDown: () => prefetch(load),
    onKeyDown: (event: KeyboardEvent) => {
      const key = hintFromKey(event)
      if (!key) return
      event.preventDefault()
      open(key)
    },
    onClick: (event: MouseEvent) => open(hintFromClick(event)),
  } as const
  return { Popup: module?.default, hint, plainProps }
}
