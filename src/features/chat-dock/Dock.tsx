import { useLayoutEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useConversations } from '@/data'
import { ChatHead } from './ChatHead'
import { DockWindow } from './DockWindow'
import { dockStore, headsOf, useDock, windowsOf } from './dock-state'

/** The room the dock takes at the bottom of the page: an open window's height, or the row of heads. */
const WINDOW_CLEARANCE = '440px'
const HEADS_CLEARANCE = '72px'

export function Dock() {
  const { t } = useTranslation()
  // A window asked for while the dock was hidden (a chat page, a narrow screen) does not take the focus when the dock comes back.
  useState(() => dockStore.settle())
  const { dock } = useDock()
  const conversations = useConversations()
  const windows = windowsOf(dock)
  const heads = headsOf(dock)
  const clearance = windows.length > 0 ? WINDOW_CLEARANCE : heads.length > 0 ? HEADS_CLEARANCE : '0px'
  // The page, the toasts and the install banner keep clear of the dock (`--dock-clearance`, index.css).
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--dock-clearance', clearance)
    return () => {
      document.documentElement.style.removeProperty('--dock-clearance')
    }
  }, [clearance])
  return (
    <aside aria-label={t('dock.label')} data-slot="chat-dock" className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-end justify-end gap-3 pe-4">
      {windows.map((id) => (
        <DockWindow key={id} id={id} />
      ))}
      {/* The heads stack at the inline-end, the oldest highest. */}
      <div data-slot="dock-rail" className="flex flex-col-reverse items-center gap-2 pb-4">
        {heads.map((id) => (
          <ChatHead key={id} id={id} rows={conversations.data} />
        ))}
      </div>
    </aside>
  )
}
