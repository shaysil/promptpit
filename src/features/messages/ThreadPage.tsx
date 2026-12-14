import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronLeftIcon, InfoIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation, useOutlet, useParams } from 'react-router'
import type { ConversationWire, MemberWire } from '@shared/chat-api.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { useOverlay } from '@/app/overlay'
import { useBreakpoint, useThreeColumns } from '@/app/useBreakpoint'
import { NotFoundPage } from '@/app/NotFoundPage'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DataError,
  useConnectionState,
  useConversation,
  useCurrentUser,
  useData,
  useDirectWith,
  useFriendState,
  useMessages,
  useOnlineFriends,
  useUserByHandle,
  type MessagesState,
  type SendTarget,
  type ThreadMessage,
} from '@/data'
import type { User } from '@/data/types'
import { FriendButton } from '@/features/people/FriendButton'
import { BLEED } from '@/features/profile/styles'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { ConnectionLine } from './ConnectionLine'
import { ChatComposer } from './ChatComposer'
import { ConversationAvatar } from './ConversationAvatar'
import { MessageList } from './MessageList'
import { conversationName } from './preview'
import { receiptFor } from './thread-model'
import { LiveTypingLine } from './TypingLine'

/**
 * The height of a thread: the screen below the bars. Phones: under the 52 px top bar and above the tab bar (and the page's
 * 12 px top gutter); from 640 px under the 60 px top bar with the page's 16 px above and below. The list scrolls inside it, so
 * the page itself never does and the composer stays in view.
 */
const FRAME =
  'flex h-[calc(100dvh-92px)] min-h-[320px] min-w-0 flex-col overflow-hidden rounded-card border border-line bg-bg text-ink shadow-card max-sm:h-[calc(100dvh-64px-var(--phone-bottom-clearance))]'

function Frame({ children }: { children: ReactNode }) {
  const panes = useThreeColumns()
  return (
    <section data-slot="thread" className={cn(FRAME, BLEED, !panes && 'mx-auto w-full max-w-[760px] max-sm:max-w-none')}>
      {children}
    </section>
  )
}

/** The thread's header: Back (below 1120 px), the face, the conversation's name (the page's one h1), a line under it, and info. */
function Header({ avatar, name, subtitle, infoHref }: { avatar: ReactNode; name: string; subtitle?: string; infoHref?: string }) {
  const { t } = useTranslation()
  const panes = useThreeColumns()
  const uiDir = useUiDir()
  return (
    <header className="flex min-h-[60px] shrink-0 items-center gap-2 border-b border-line px-2">
      <title>{`${name} | ${t('app.name')}`}</title>
      {panes ? null : (
        <Link to="/messages" aria-label={t('common.back')} className={buttonVariants({ variant: 'ghost', size: 'icon' })}>
          <ChevronLeftIcon aria-hidden className="size-5 rtl:-scale-x-100" />
        </Link>
      )}
      <div className={cn('flex min-w-0 flex-1 items-center gap-3', panes && 'ps-2')}>
        {avatar}
        <div className="flex min-w-0 flex-col">
          <h1 dir={textDirection(name, uiDir)} className="m-0 truncate text-heading">
            {name}
          </h1>
          {subtitle ? (
            <p className="m-0 truncate text-small text-muted">
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
      {infoHref ? (
        <Link to={infoHref} aria-label={t('chat.thread.info')} className={buttonVariants({ variant: 'ghost', size: 'icon' })}>
          <InfoIcon aria-hidden className="size-5" />
        </Link>
      ) : null}
    </header>
  )
}

/** The thread while it loads, with the one h1 a screen needs. */
function ThreadSkeleton() {
  const { t } = useTranslation()
  return (
    <Frame>
      <h1 className="sr-only">{t('nav.messages')}</h1>
      <div role="status" aria-label={t('chat.thread.loading')} className="flex flex-1 flex-col gap-3 p-4">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="ms-auto h-10 w-1/2" />
        <Skeleton className="h-16 w-3/5" />
      </div>
    </Frame>
  )
}

function Problem({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Frame>
      <h1 className="sr-only">{t('nav.messages')}</h1>
      <div className="flex flex-1 items-center justify-center overflow-y-auto">{children}</div>
    </Frame>
  )
}

/** Why the composer is replaced (RC-spec §4, §5): no longer friends, a blocked account, or the person is out of the group. */
function ReadOnlyFooter({ reason, other }: { reason: NonNullable<ConversationWire['readOnly']> | 'never_friends'; other?: User }) {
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
function ComposerSlot({ target, members, person, me, autoFocus, draftFrom }: { target: SendTarget; members?: readonly MemberWire[]; person?: User; me: User; autoFocus?: boolean; draftFrom?: string }) {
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
 * and never for one the person already read (`lastRead`, from the conversation).
 */
function useMarkRead(conversationId: string | undefined, newest: string | undefined, lastRead: string | undefined, atBottom: boolean) {
  const { chat } = useData()
  const active = useActive()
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

interface BodyProps {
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
}

/** Everything under the header: the connection line, the messages, the typing line and the footer. */
function Body({ conversationId, kind, me, messages, members, extraPeople = [], footer, viewer = false }: BodyProps) {
  const { t } = useTranslation()
  const { open } = useOverlay()
  const { hash } = useLocation()
  const now = useNow()
  // Landing on a `#m-<id>` link is not reading to the end: the thread counts as read once the list is at the bottom.
  const [atBottom, setAtBottom] = useState(() => !hash.startsWith('#m-'))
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
  useMarkRead(conversationId, newestIncoming, lastRead, atBottom)

  const anchor = hash.startsWith('#m-') ? decodeURIComponent(hash.slice(3)) : undefined
  const openImage = useCallback((messageId: string, index: number) => open({ view: 'image', messageId, index }), [open])

  let content: ReactNode
  if (list === undefined) {
    content =
      messages.status === 'error' ? (
        <div className="flex flex-1 items-center justify-center overflow-y-auto">
          <ErrorState mascot="error" inCard onRetry={messages.refetch} />
        </div>
      ) : messages.status === 'offline' ? (
        <div className="flex flex-1 items-center justify-center overflow-y-auto">
          <OfflineState mascot="offline" inCard onRetry={messages.refetch} />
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

/** `/messages/:conversationId` (RC-spec §1, §4). A conversation the person cannot see is the not-found page. */
function ConversationThread({ id }: { id: string }) {
  const { t } = useTranslation()
  const conversation = useConversation(id)
  const messages = useMessages(id)
  const onlineFriends = useOnlineFriends()
  // The first message of a direct chat brought the person here (`UnsentThreadWith`): the cursor stays in the box.
  const arrival = useLocation().state as { focusComposer?: boolean; draftFrom?: string } | null
  const focusComposer = arrival?.focusComposer === true
  const current = useCurrentUser()
  const keptMe = useRef<User | undefined>(undefined)
  if (current) keptMe.current = current
  const me = current ?? keptMe.current
  const { status, error } = conversation
  // Offline the hooks give no data. The thread stays as the person last saw it (its messages and queued sends are still
  // there, RC-spec §8): the conversation is kept from the last time it was read.
  const last = useRef<ConversationWire | undefined>(undefined)
  if (conversation.data) last.current = conversation.data
  const conv = conversation.data ?? (status === 'offline' ? last.current : undefined)

  if (status === 'error' && error instanceof DataError && error.code === 'not_found') return <NotFoundPage />
  if (!conv && status === 'offline') {
    return (
      <Problem>
        <OfflineState mascot="offline" inCard onRetry={conversation.refetch} />
      </Problem>
    )
  }
  if (!conv && status === 'error') {
    return (
      <Problem>
        <ErrorState mascot="error" inCard onRetry={conversation.refetch} />
      </Problem>
    )
  }
  if (!conv || !me) return <ThreadSkeleton />

  const name = conversationName(conv, t)
  const online = conv.kind === 'direct' && (onlineFriends.data && conv.other ? onlineFriends.data.includes(conv.other.id) : conv.online === true)
  const count = conv.members.filter((m) => m.active && !m.blocked).length
  const subtitle = conv.kind === 'group' ? t('chat.thread.members', { count }) : online ? t('messages.online') : undefined
  const other = conv.kind === 'direct' ? (conv.other ?? conv.members.find((m) => m.userId !== me.id)?.user) : undefined
  return (
    <Frame>
      <Header
        avatar={<ConversationAvatar row={conv} name={name} online={online} />}
        name={name}
        subtitle={subtitle}
        infoHref={conv.kind === 'group' ? `/messages/${encodeURIComponent(conv.id)}/info` : undefined}
      />
      <Body
        conversationId={conv.id}
        kind={conv.kind}
        me={me}
        messages={messages}
        members={conv.members}
        viewer
        footer={
          conv.readOnly ? (
            <ReadOnlyFooter reason={conv.readOnly} other={other} />
          ) : (
            <ComposerSlot target={{ conversationId: conv.id }} members={conv.members} me={me} autoFocus={focusComposer} draftFrom={arrival?.draftFrom} />
          )
        }
      />
    </Frame>
  )
}

/**
 * `/messages/to/:handle` (RC-spec §1): a direct thread with a friend and no conversation yet. Its first message makes the
 * conversation; the queued send shows as "Sending…" (`useMessages` with `withUser`), and once the conversation exists the URL
 * is replaced with `/messages/:id`. A conversation that already exists is opened at once.
 */
function UnsentThread({ handle }: { handle: string }) {
  const person = useUserByHandle(handle)
  const me = useCurrentUser()
  if (person.status === 'error') {
    return (
      <Problem>
        <ErrorState mascot="error" inCard onRetry={person.refetch} />
      </Problem>
    )
  }
  if (person.status === 'offline') {
    return (
      <Problem>
        <OfflineState mascot="offline" inCard onRetry={person.refetch} />
      </Problem>
    )
  }
  if (person.status === 'loading' || !me) return <ThreadSkeleton />
  if (!person.data || person.data.id === me.id) return <NotFoundPage />
  return <UnsentThreadWith person={person.data} me={me} />
}

function UnsentThreadWith({ person, me }: { person: User; me: User }) {
  const { t } = useTranslation()
  const direct = useDirectWith(person.id)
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
  // A first message was sent from this screen (not an old conversation just opened): the box keeps the cursor on the next screen.
  const sentHere = sent || sends.pending.length > 0
  if (sentHere && !sent) setSent(true)
  if (direct.data) return <Navigate replace state={{ focusComposer: sentHere, draftFrom: `to:${person.id}` }} to={`/messages/${encodeURIComponent(direct.data.id)}`} />
  if (direct.status === 'error' || direct.status === 'offline') {
    return (
      <Problem>
        {direct.status === 'error' ? <ErrorState mascot="error" inCard onRetry={direct.refetch} /> : <OfflineState mascot="offline" inCard onRetry={direct.refetch} />}
      </Problem>
    )
  }
  if (direct.status === 'loading' || friend.status === 'loading') return <ThreadSkeleton />
  const online = onlineFriends.data?.includes(person.id) === true
  const notFriends = friend.data !== undefined && friend.data.state !== 'friends'
  return (
    <Frame>
      <Header avatar={<ConversationAvatar row={{ kind: 'direct', avatars: [person] }} name={person.displayName} online={online} />} name={person.displayName} subtitle={online ? t('messages.online') : undefined} />
      <Body
        kind="direct"
        me={me}
        messages={messages}
        members={[]}
        extraPeople={[person]}
        footer={person.blocked ? <ReadOnlyFooter reason="blocked" /> : notFriends ? <ReadOnlyFooter reason="never_friends" other={person} /> : <ComposerSlot target={{ userId: person.id }} person={person} me={me} />}
      />
    </Frame>
  )
}

/**
 * The thread screen of `/messages/:conversationId` and `/messages/to/:handle`. Its child route `info` (RC.17) renders in the
 * Outlet: a dialog over the thread from 640 px, which stays mounted; on a phone the info page replaces the thread.
 */
export function ThreadPage() {
  const { conversationId, handle } = useParams()
  const outlet = useOutlet()
  const wide = useBreakpoint() === 'wide'
  if (handle !== undefined) return <UnsentThread key={handle} handle={handle} />
  if (outlet && !wide) return outlet
  return (
    <>
      <ConversationThread key={conversationId} id={conversationId ?? ''} />
      {outlet}
    </>
  )
}
