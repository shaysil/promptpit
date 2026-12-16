import { useEffect } from 'react'
import type { ConversationRowWire } from '@shared/chat-api.ts'
import { DataError, useCurrentUser, useOnlineFriends } from '@/data'
import { useConversation } from '@/data/chat-hooks'
import { useUserByHandle } from '@/data/screen-hooks'
import type { User } from '@/data/types'
import { useKept } from '@/features/messages/useKept'
import { dockStore, unsentHandle } from './dock-state'

/**
 * What a dock entry (a window or a head) shows: a conversation's row, or the friend of an unsent thread. A conversation is
 * read from the list the dock already holds, and from its own read only when the list has no row for it. An entry that is
 * gone (a conversation the person cannot see, a person who does not exist, themselves) closes itself: the stored list can
 * hold ids from another account or an old session.
 */
export interface DockEntry {
  /** The conversation row, when the entry is a conversation. */
  row?: ConversationRowWire
  /** The friend, when the entry is an unsent thread. */
  person?: User
  online: boolean
  /** Still waiting for the first answer. */
  loading: boolean
}

export function useDockEntry(id: string, rows: readonly ConversationRowWire[] | undefined): DockEntry {
  const handle = unsentHandle(id)
  const listed = handle === undefined ? rows?.find((r) => r.id === id) : undefined
  const conversation = useConversation(handle === undefined && !listed ? id : undefined)
  const found = useUserByHandle(handle)
  const me = useCurrentUser()
  const onlineFriends = useOnlineFriends()
  const row = listed ?? conversation.data
  // Offline the hooks give no data: a friend's unsent thread keeps its person (and "nobody"), so a first message can be queued.
  const person = (useKept(found.data, found.status === 'offline') ?? undefined)

  const gone =
    (conversation.status === 'error' && conversation.error instanceof DataError && conversation.error.code === 'not_found') ||
    (handle !== undefined && found.status === 'ready' && (!person || person.id === me?.id))
  useEffect(() => {
    if (gone) dockStore.close(id)
  }, [gone, id])

  const other = row?.kind === 'direct' ? row.other : person
  const online = other ? (onlineFriends.data ? onlineFriends.data.includes(other.id) : row?.online === true) : false
  return { row, person, online, loading: !row && !person && !gone }
}
