import { useLayoutEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useConversations } from '@/data/chat-hooks'
import { ChatBubble } from './ChatBubble'
import { ChatHead } from './ChatHead'
import { DockWindow } from './DockWindow'
import { headsOf, useDock, windowsOf } from './dock-state'

/** The room the dock takes at the bottom of the page (UX-spec §6.2): the bubble (56 px, 16 px under it) and 56 px for each head above it, or an open window's height when that is more. */
const WINDOW_CLEARANCE = 440
const BUBBLE_CLEARANCE = 88
const HEAD_STEP = 56

export function Dock() {
  const { t } = useTranslation()
  const { dock } = useDock()
  const conversations = useConversations()
  const windows = windowsOf(dock)
  const heads = headsOf(dock)
  const clearance = `${Math.max(windows.length > 0 ? WINDOW_CLEARANCE : 0, BUBBLE_CLEARANCE + HEAD_STEP * heads.length)}px`
  // The page, the toasts and the install banner keep clear of the dock (`--dock-clearance`, index.css).
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--dock-clearance', clearance)
    return () => {
      document.documentElement.style.removeProperty('--dock-clearance')
    }
  }, [clearance])
  // One stable landmark: it always holds the bubble, so the bubble never remounts when a window or a head comes or goes.
  return (
    <aside
      aria-label={t('dock.label')}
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
    </aside>
  )
}
