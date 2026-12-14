import { useState } from 'react'
import { useLocation } from 'react-router'
import { useThreeColumns } from '@/app/useBreakpoint'
import { useConversations, useCurrentUser } from '@/data'
import { ChatHead } from './ChatHead'
import { DockListPopover } from './DockListPopover'
import { DockWindow } from './DockWindow'
import { dockStore, headsOf, onMessagesPages, useDock, windowsOf } from './dock-state'

function Dock() {
  // A window asked for while the dock was hidden (a chat page, a narrow screen) does not take the focus when the dock comes back.
  useState(() => dockStore.settle())
  const { dock } = useDock()
  const conversations = useConversations()
  const windows = windowsOf(dock)
  const heads = headsOf(dock)
  return (
    <div data-slot="chat-dock" className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-end justify-end gap-3 pe-4">
      {windows.map((id) => (
        <DockWindow key={id} id={id} />
      ))}
      {/* The Chats button at the bottom of the rail; the heads stack above it, the oldest highest. */}
      <div data-slot="dock-rail" className="flex flex-col-reverse items-center gap-2 pb-4">
        <DockListPopover conversations={conversations} />
        {heads.map((id) => (
          <ChatHead key={id} id={id} rows={conversations.data} />
        ))}
      </div>
    </div>
  )
}

/**
 * The floating chat dock (RC-spec §3): from 1120 px, along the bottom at the inline-end, on every page but the chat pages.
 * Up to three chat windows side by side; older chats are heads. It is not modal and adds no history entries; the windows
 * come and go with the stored state (`dock-state.ts`), never with an incoming message.
 */
export function ChatDock() {
  const wide = useThreeColumns()
  const { pathname } = useLocation()
  const me = useCurrentUser()
  if (!wide || onMessagesPages(pathname) || !me) return null
  return <Dock />
}
