import { useLayoutEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useConversations } from '@/data'
import { ChatBubble } from './ChatBubble'
import { ChatHead } from './ChatHead'
import { DockWindow } from './DockWindow'
import { headsOf, useDock, windowsOf } from './dock-state'

/** The room the dock takes at the bottom of the page: an open window's height, or the heads above the bubble, or the bubble alone (UX-spec §6.2). */
const WINDOW_CLEARANCE = '440px'
const HEADS_CLEARANCE = '144px'
const BUBBLE_CLEARANCE = '88px'

export function Dock() {
  const { t } = useTranslation()
  const { dock } = useDock()
  const conversations = useConversations()
  const windows = windowsOf(dock)
  const heads = headsOf(dock)
  const clearance = windows.length > 0 ? WINDOW_CLEARANCE : heads.length > 0 ? HEADS_CLEARANCE : BUBBLE_CLEARANCE
  // The page, the toasts and the install banner keep clear of the dock (`--dock-clearance`, index.css).
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--dock-clearance', clearance)
    return () => {
      document.documentElement.style.removeProperty('--dock-clearance')
    }
  }, [clearance])
  // An empty dock is no landmark: a screen reader would meet a region with nothing in it, and the page would count a third column.
  const Root = windows.length > 0 || heads.length > 0 ? 'aside' : 'div'
  return (
    <Root
      aria-label={Root === 'aside' ? t('dock.label') : undefined}
      data-slot="chat-dock"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-end justify-end gap-3 pe-4"
    >
      {windows.map((id) => (
        <DockWindow key={id} id={id} />
      ))}
      {/* The rail at the inline-end: the chat bubble is its lowest item, the heads stack above it, the oldest highest. */}
      <div data-slot="dock-rail" className="flex flex-col-reverse items-center gap-2 pb-4">
        <ChatBubble />
        {heads.map((id) => (
          <ChatHead key={id} id={id} rows={conversations.data} />
        ))}
      </div>
    </Root>
  )
}
