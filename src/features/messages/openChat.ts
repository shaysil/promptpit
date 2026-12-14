import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useThreeColumns } from '@/app/useBreakpoint'
import { dockStore, onMessagesPages, unsentId } from '@/features/chat-dock/dock-state'

/** A thread to open: a conversation that exists, or a friend's unsent thread (no conversation yet, RC-spec §1). */
export type ChatDestination = { conversationId: string } | { handle: string }

export function chatPath(destination: ChatDestination): string {
  return 'conversationId' in destination
    ? `/messages/${encodeURIComponent(destination.conversationId)}`
    : `/messages/to/${encodeURIComponent(destination.handle)}`
}

/**
 * The one place that decides how a Message button or a shared-post picker opens a chat (RC-spec §1, §3). From 1120 px
 * (`useThreeColumns()`) it opens a window of the chat dock, with no navigation; below that, and on the chat pages (where the
 * dock is hidden), it goes to the thread page.
 */
export function useOpenChat(): (destination: ChatDestination) => void {
  const navigate = useNavigate()
  const docked = useThreeColumns()
  const { pathname } = useLocation()
  const inDock = docked && !onMessagesPages(pathname)
  return useCallback(
    (destination) => {
      if (inDock) dockStore.open('conversationId' in destination ? destination.conversationId : unsentId(destination.handle))
      else void navigate(chatPath(destination))
    },
    [navigate, inDock],
  )
}
