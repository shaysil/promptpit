import { useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConversationRowWire } from '@shared/chat-api.ts'
import { Badge } from '@/components/ui/badge'
import { ConversationAvatar } from '@/features/messages/ConversationAvatar'
import { conversationName, rowStatus } from '@/features/messages/preview'
import { isolate } from '@/lib/bidi'
import { dockStore, useFocusRequest } from './dock-state'
import { useDockEntry } from './useDockEntry'

/**
 * A minimized chat (RC-spec §3): the face of the conversation in a round button, with a presence dot while a friend is
 * online (§4) and an unread badge (not for a muted conversation, as in the Messages badge). It restores the window; Escape
 * in a window lands the focus here.
 */
export function ChatHead({ id, rows }: { id: string; rows: readonly ConversationRowWire[] | undefined }) {
  const { t } = useTranslation()
  const { row, person, online } = useDockEntry(id, rows)
  const button = useRef<HTMLButtonElement>(null)
  const unreadId = useId()
  useFocusRequest(id, 'head', () => button.current?.focus())

  const name = row ? conversationName(row, t) : (person?.displayName ?? t('feed.unknownAuthor'))
  const unread = row && !row.muted ? row.unread : 0
  const status = row ? rowStatus(row, online, t) : online ? t('messages.online') : ''
  return (
    <button
      ref={button}
      type="button"
      data-slot="chat-head"
      aria-label={t('dock.head', { name: isolate(name) })}
      aria-describedby={status ? unreadId : undefined}
      onClick={() => dockStore.open(id)}
      className="pointer-events-auto relative inline-flex size-12 items-center justify-center rounded-pill border border-line bg-bg outline-none transition-colors hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ConversationAvatar row={row ?? { kind: 'direct', avatars: person ? [person] : [] }} name={name} online={online} ring="ring-bg" />
      {status ? (
        <span id={unreadId} className="sr-only">
          {status}
        </span>
      ) : null}
      {unread > 0 ? (
        <>
          <Badge variant="brand" aria-hidden className="absolute -top-1 -end-1 h-[18px] min-w-[18px] px-[5px] text-small font-semibold">
            {unread > 99 ? '99+' : unread}
          </Badge>
        </>
      ) : null}
    </button>
  )
}
