import { once } from '@/lib/deferred'
import { useDeferredMenu } from '@/components/useDeferredMenu'
import { TOP_ITEM_CLASS } from '@/app/layouts/NavItem'
import { cn } from '@/lib/utils'
import { MessagesTriggerContent } from './MessagesTriggerContent'

// The popover (Base UI's popover and its positioning code) loads on the first touch of the item, not with the feed (SPEC §10.2).
const loadMessagesPopup = once(() => import('./DockListPopup'))

/**
 * The Messages item of the top bar from 1120 px, off the chat pages (RC-spec §3): it looks as the other items do, shows the
 * Messages badge, and opens a compact list of the conversations (`DockListPopup`). Until the popover code has loaded the
 * item is a plain button that asks for it. On the chat pages and below 1120 px the item is the plain link (`TopBar`).
 */
export function MessagesPopover() {
  const { Popup, plainProps } = useDeferredMenu(loadMessagesPopup)
  if (Popup) return <Popup />
  return (
    <button
      type="button"
      data-slot="nav-messages"
      {...plainProps}
      aria-haspopup="dialog"
      // Only the keys that cancel a press still waiting: arrows open a menu, not this popover.
      onKeyDown={(event) => {
        if (event.key === 'Escape') plainProps.onKeyDown(event)
      }}
      className={cn(TOP_ITEM_CLASS, 'cursor-pointer')}
    >
      <MessagesTriggerContent />
    </button>
  )
}
