import { useCallback } from 'react'
import { useNavigate } from 'react-router'

/** A thread to open: a conversation that exists, or a friend's unsent thread (no conversation yet, RC-spec §1). */
export type ChatDestination = { conversationId: string } | { handle: string }

export function chatPath(destination: ChatDestination): string {
  return 'conversationId' in destination
    ? `/messages/${encodeURIComponent(destination.conversationId)}`
    : `/messages/to/${encodeURIComponent(destination.handle)}`
}

/**
 * The one place that decides how a Message button or a shared-post picker opens a chat. For now every width goes to the
 * full thread page. RC.19 (the dock) changes this function only: from 1120 px (`useThreeColumns()`) it opens a dock
 * window for the destination instead of navigating, and below that it keeps navigating (RC-spec §1, §3).
 */
export function useOpenChat(): (destination: ChatDestination) => void {
  const navigate = useNavigate()
  return useCallback((destination) => void navigate(chatPath(destination)), [navigate])
}
