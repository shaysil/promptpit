// "Send in a message" (RC-spec §4): the post card's more menu opens this picker (`?view=share&post=<id>`). It lists the person's
// conversations, then the friends they have no conversation with yet; choosing one sends the post as a shared-post message.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { newId } from '@shared/domain/ids.ts'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import type { ConversationRowWire } from '@shared/chat-api.ts'
import type { OverlayState } from '@/app/overlay'
import { Avatar } from '@/components/Avatar'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useCurrentUser, useData, useFriends, useOnline } from '@/data'
import { useConversations } from '@/data/chat-hooks'
import type { User } from '@/data/types'
import { isolate } from '@/lib/bidi'
import { toast } from '@/lib/toast'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { ConversationAvatar } from './ConversationAvatar'
import { conversationName } from './preview'

/** One place to send the post: a conversation, or a friend who has none yet. */
type Choice = { key: string; name: string; row?: ConversationRowWire; friend?: User }

const ROW = 'flex min-h-14 w-full min-w-0 items-center gap-3 rounded-panel px-2 py-1.5 text-start aria-disabled:pointer-events-none aria-disabled:opacity-50 hover:bg-surface'

function Choices({ postId, onDone }: { postId: string; onDone(): void }) {
  const { t } = useTranslation()
  const data = useData()
  const uiDir = useUiDir()
  const me = useCurrentUser()
  const conversations = useConversations()
  const friends = useFriends(me?.id ?? '')
  const online = useOnline()
  const [sending, setSending] = useState<string | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const choices = useMemo<Choice[]>(() => {
    // A conversation the person cannot send in (left, blocked, no longer friends) is not offered; the server says which.
    const rows = (conversations.data ?? []).filter((row) => !row.readOnly)
    const withConversation = new Set(rows.flatMap((row) => (row.kind === 'direct' && row.other ? [row.other.id] : [])))
    return [
      ...rows.map((row) => ({ key: row.id, name: conversationName(row, t), row })),
      ...(friends.data ?? []).filter((f) => !withConversation.has(f.id)).map((friend) => ({ key: `u:${friend.id}`, name: friend.displayName, friend })),
    ]
  }, [conversations.data, friends.data, t])

  async function send(choice: Choice) {
    if (sending) return
    // A share is not queued: offline it would wait for minutes behind a picker that looks stuck.
    if (!online) {
      toast.error(t('auth.error.offline'))
      return
    }
    setSending(choice.key)
    // Made here so a refused share can be discarded: it must not stay in the thread as "Not sent".
    const clientId = newId()
    try {
      // A friend whose conversation is on a page that is not loaded must not get a second one: ask first.
      const existing = choice.friend ? await data.chat.directWith(choice.friend.id) : null
      const target = choice.row ? { conversationId: choice.row.id } : existing ? { conversationId: existing.id } : { userId: choice.friend!.id }
      await data.chat.send(target, { clientId, sharedPostId: postId })
    } catch (error) {
      data.chat.discard(clientId)
      if (alive.current) setSending(null)
      toast.error(t(error instanceof DataError && error.code === 'offline' ? 'auth.error.offline' : 'chat.share.failed'))
      return
    }
    toast.success(t('chat.share.sent'))
    // The person may have closed the picker while it sent: closing again would go back a page.
    if (alive.current) onDone()
  }

  const retry = () => {
    conversations.refetch()
    friends.refetch()
  }
  const first = conversations.data === undefined || friends.data === undefined
  if (first) {
    if (conversations.status === 'offline' || friends.status === 'offline') return <OfflineState />
    if (conversations.status === 'error' || friends.status === 'error') {
      return <ErrorState onRetry={retry} />
    }
    return (
      <div role="status" aria-label={t('chat.share.loading')} className="flex flex-col gap-4 py-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-11 rounded-pill" />
            <Skeleton className="h-4 w-40" />
          </div>
        ))}
      </div>
    )
  }
  if (choices.length === 0 && !conversations.hasMore) return <EmptyState title={t('chat.share.empty')} />
  return (
    <>
      <ul aria-label={t('chat.share.list')} className="m-0 flex list-none flex-col p-0">
        {choices.map((choice) => (
          <li key={choice.key} className="min-w-0">
            <button
              type="button"
              aria-label={t('chat.share.to', { name: isolate(choice.name) })}
              aria-disabled={sending !== null || undefined}
              onClick={() => void send(choice)}
              className={cn(ROW, sending === choice.key && 'bg-surface')}
            >
              {choice.row ? (
                <ConversationAvatar row={choice.row} name={choice.name} online={false} />
              ) : (
                <Avatar name={choice.friend!.displayName} handle={choice.friend!.handle} {...avatarSources(choice.friend!)} size={44} decorative />
              )}
              <span dir={textDirection(choice.name, uiDir)} className="min-w-0 flex-1 truncate text-label">
                {choice.name}
              </span>
              {sending === choice.key ? <span className="shrink-0 text-meta text-muted">{t('chat.share.sending')}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {conversations.hasMore ? (
        <Button variant="secondary" className="mt-2 self-center" onClick={conversations.loadMore} aria-disabled={conversations.loadingMore || undefined}>
          {t('messages.loadMore')}
        </Button>
      ) : null}
    </>
  )
}

/** A dialog over the current page (SPEC §6.1): Back, Escape, the close button or a press outside close it. */
export function SharePicker({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) {
  const { t } = useTranslation()
  const { postId } = overlay
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)] sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t('chat.share.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('chat.share.description')}</DialogDescription>
        </DialogHeader>
        <div className="-mx-5 min-h-0 overflow-y-auto px-5">
          {postId ? <Choices key={postId} postId={postId} onDone={onClose} /> : <p className="m-0 py-4 text-center text-muted">{t('chat.share.unavailable')}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
