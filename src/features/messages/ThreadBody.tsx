// The parts of a thread under its header, shared by the thread page and the dock's chat windows (PLAN RC.19, RC-spec §1, §3):
// the connection line, the messages, the typing line and the footer (composer or the reason there is none), the read
// marking, and the state of a thread with a friend that has no conversation yet.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConversationWire, MemberWire } from '@shared/chat-api.ts'
import { useOverlay } from '@/app/overlay'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Skeleton } from '@/components/ui/skeleton'
import { useConnectionState, useData, useOnlineFriends, type SendTarget } from '@/data'
import { useDirectWith, useMessages, type MessagesState, type ThreadMessage } from '@/data/chat-hooks'
import { useFriendState } from '@/data/screen-hooks'
import type { User } from '@/data/types'
import { FriendButton } from '@/features/people/FriendButton'
import { ChatComposer } from './ChatComposer'
import { ConnectionLine } from './ConnectionLine'
import { MessageList } from './MessageList'
import { receiptFor } from './thread-model'
import { LiveTypingLine } from './TypingLine'

/** Why the composer is replaced (RC-spec §4, §5): no longer friends, a blocked account, or the person is out of the group. */
export function ReadOnlyFooter({ reason, other }: { reason: NonNullable<ConversationWire['readOnly']> | 'never_friends'; other?: User }) {
  const { t } = useTranslation()
  const key = reason === 'not_friends' ? 'notFriends' : reason === 'never_friends' ? 'neverFriends' : reason
  return (
    <div data-slot="read-only" className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-3">
      <p className="m-0 text-meta text-muted">{t(`chat.readOnly.${key}`)}</p>
      {(reason === 'not_friends' || reason === 'never_friends') && other ? <FriendButton userId={other.id} name={other.displayName} blocked={other.blocked} /> : null}
    </div>
  )
}

/** Where the chat composer goes (RC-spec §4): under the typing line, the thread's full width. */
export function ComposerSlot({ target, members, person, me, autoFocus, draftFrom }: { target: SendTarget; members?: readonly MemberWire[]; person?: User; me: User; autoFocus?: boolean; draftFrom?: string }) {
  // The picker offers the members who can be mentioned; a thread with no conversation yet has the one friend.
  const candidates = useMemo(() => (members ? members.filter((m) => m.active && !m.blocked).map((m) => m.user) : person ? [person] : []), [members, person])
  return (
    <div data-slot="chat-composer-slot" className="shrink-0">
      <ChatComposer target={target} candidates={candidates} me={me} autoFocus={autoFocus} draftFrom={draftFrom} />
    </div>
  )
}

/** The thread is at the bottom, visible and focused: what a message needs before it counts as read (RC-spec §4). */
function useActive(): boolean {
  const read = () => document.visibilityState === 'visible' && document.hasFocus()
  const [active, setActive] = useState(read)
  useEffect(() => {
    const update = () => setActive(read())
    update()
    window.addEventListener('focus', update)
    window.addEventListener('blur', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.removeEventListener('focus', update)
      window.removeEventListener('blur', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return active
}

/**
 * Tells the server how far this person has read (`markRead`), but only while the newest message from someone else is in
 * view: the list is at the bottom, the document is visible and the window has focus. It asks again only for a newer message,
 * and never for one the person already read (`lastRead`, from the conversation). A dock window follows the same rules: it
 * is mounted only while it is open and not minimized.
 */
function useMarkRead(conversationId: string | undefined, newest: string | undefined, lastRead: string | undefined, atBottom: boolean, focused: boolean) {
  const { chat } = useData()
  const active = useActive() && focused
  // A failed mark is tried again when the socket opens again: the connection state is one of the effect's inputs.
  const connection = useConnectionState()
  const marked = useRef('')
  useEffect(() => {
    if (!conversationId || !newest || !atBottom || !active) return
    if ((lastRead !== undefined && newest <= lastRead) || newest <= marked.current) return
    marked.current = newest
    chat.markRead(conversationId, newest).catch(() => {
      if (marked.current === newest) marked.current = ''
    })
  }, [chat, conversationId, newest, lastRead, atBottom, active, connection])
}

/** The time now, refreshed every 30 s: the 15-minute edit window and "Today" are judged against it. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

export interface ThreadBodyProps {
  conversationId?: string
  kind: 'direct' | 'group'
  me: User
  messages: Pick<MessagesState, 'status' | 'data' | 'hasMore' | 'loadOlder' | 'loadingOlder' | 'loadOlderError' | 'refetch'>
  members: readonly MemberWire[]
  /** People to name when there are no members to read (a thread with no conversation yet). */
  extraPeople?: readonly User[]
  footer: ReactNode
  /** Images open in the viewer (not for a thread with no conversation yet). */
  viewer?: boolean
  /** A message id from a `#m-<id>` link: the list scrolls to it. Landing on one is not reading to the end. */
  anchor?: string
  /** In a dock window: the viewer is told the conversation (`conv`), because the page's route is not this thread; and no Pit in a dialog. */
  dock?: boolean
  /** In a dock window: the focus is inside it. Several windows are open at once, so only the one being used counts as read (RC-spec §4). The page has no such rule. */
  focused?: boolean
}

/** Everything under the header: the connection line, the messages, the typing line and the footer. */
export function ThreadBody({ conversationId, kind, me, messages, members, extraPeople = [], footer, viewer = false, anchor, dock = false, focused = true }: ThreadBodyProps) {
  const { t } = useTranslation()
  const { open } = useOverlay()
  const now = useNow()
  // Landing on a `#m-<id>` link is not reading to the end: the thread counts as read once the list is at the bottom.
  const [atBottom, setAtBottom] = useState(() => anchor === undefined)
  const people = useMemo(() => {
    const map = new Map<string, User>()
    for (const person of extraPeople) map.set(person.id, person)
    for (const member of members) map.set(member.userId, member.user)
    map.set(me.id, me)
    return map
  }, [members, extraPeople, me])
  const candidates = useMemo(() => members.filter((m) => m.active && !m.blocked).map((m) => m.user), [members])
  const list = messages.data
  const receipt = useMemo(() => (list ? receiptFor(list, me.id, members, kind) : null), [list, me.id, members, kind])
  const newestIncoming = useMemo(() => {
    const found = [...(list ?? [])].reverse().find((m) => !m.pending && !m.system && !m.deletedAt && m.authorId !== undefined && m.authorId !== me.id)
    return found?.id
  }, [list, me.id])
  const lastRead = members.find((m) => m.userId === me.id)?.lastReadMessageId
  useMarkRead(conversationId, newestIncoming, lastRead, atBottom, focused)

  const openImage = useCallback(
    (messageId: string, index: number) => open({ view: 'image', messageId, index, ...(dock && conversationId ? { conversationId } : {}) }),
    [open, dock, conversationId],
  )

  let content: ReactNode
  if (list === undefined) {
    content =
      messages.status === 'error' ? (
        <div className="flex flex-1 items-center justify-center overflow-y-auto">
          <ErrorState mascot={dock ? undefined : 'error'} inCard onRetry={messages.refetch} />
        </div>
      ) : messages.status === 'offline' ? (
        <div className="flex flex-1 items-center justify-center overflow-y-auto">
          <OfflineState mascot={dock ? undefined : 'offline'} inCard onRetry={messages.refetch} />
        </div>
      ) : (
        <div role="status" aria-label={t('chat.thread.loading')} className="flex flex-1 flex-col gap-3 p-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="ms-auto h-10 w-1/2" />
          <Skeleton className="h-16 w-3/5" />
        </div>
      )
  } else if (list.length === 0) {
    content = (
      <div className="flex flex-1 items-center justify-center p-6">
        <p className="m-0 text-center text-body text-muted">{t('chat.thread.empty')}</p>
      </div>
    )
  } else {
    content = (
      <MessageList
        messages={list}
        me={me.id}
        kind={kind}
        people={people}
        candidates={candidates}
        now={now}
        hasMore={messages.hasMore}
        loadOlder={messages.loadOlder}
        loadingOlder={messages.loadingOlder}
        loadOlderError={messages.loadOlderError}
        receipt={receipt}
        anchor={anchor}
        onPinnedChange={setAtBottom}
        onOpenImage={viewer ? openImage : undefined}
      />
    )
  }

  return (
    <>
      <ConnectionLine />
      {content}
      <LiveTypingLine conversationId={conversationId} meId={me.id} people={people} />
      {footer}
    </>
  )
}

/**
 * A direct thread with a friend and no conversation yet (RC-spec §1): the conversation that exists (`direct`), whether they
 * are still friends, whether they are online, and the queued sends shown as the thread's messages. `sentHere` is true once a
 * first message was sent from this screen (not an old conversation just opened). The page and a dock window show it alike.
 */
export function useUnsentThread(person: User) {
  const read = useDirectWith(person.id)
  // Offline the hooks give no data. Once there was no conversation, the thread stays as it was, so a first message can be
  // queued (RC-spec §8); a thread that was never read online still says it is offline.
  const [none, setNone] = useState(false)
  if (read.status === 'ready' && none !== !read.data) setNone(!read.data)
  const direct = read.status === 'offline' && none ? { ...read, data: null, status: 'ready' as const } : read
  const friend = useFriendState(person.id)
  const onlineFriends = useOnlineFriends()
  const sends = useMessages(undefined, { withUser: person.id })
  const [sent, setSent] = useState(false)
  const messages = useMemo(
    () => ({
      status: 'ready' as const,
      data: sends.pending as ThreadMessage[],
      hasMore: false,
      loadOlder: () => {},
      loadingOlder: false,
      loadOlderError: false,
      refetch: sends.refetch,
    }),
    [sends.pending, sends.refetch],
  )
  const sentHere = sent || sends.pending.length > 0
  if (sentHere && !sent) setSent(true)
  return {
    direct,
    friend,
    messages,
    sentHere,
    online: onlineFriends.data?.includes(person.id) === true,
    notFriends: friend.data !== undefined && friend.data.state !== 'friends',
  }
}
