import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ExpandIcon, MinusIcon, XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ConversationWire } from '@shared/chat-api.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Button, buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useCurrentUser, useOnlineFriends } from '@/data'
import { useConversation, useMessages } from '@/data/chat-hooks'
import type { User } from '@/data/types'
import { ConversationAvatar } from '@/features/messages/ConversationAvatar'
import { conversationName } from '@/features/messages/preview'
import { ComposerSlot, ReadOnlyFooter, ThreadBody, useUnsentThread } from '@/features/messages/ThreadBody'
import { useUiDir } from '@/lib/useUiDir'
import { dockStore, hasPendingFocus, takeHandoff, unsentHandle, useFocusRequest } from './dock-state'
import { useDockEntry } from './useDockEntry'

/** The size of a window (RC-spec §3: about 328 x 440), kept clear of the 60 px top bar on a short screen. */
const WINDOW =
  'pointer-events-auto flex h-[440px] max-h-[calc(100dvh-72px)] w-[328px] min-w-0 flex-col overflow-hidden rounded-t-card border border-b-0 border-line bg-bg text-ink shadow-card outline-none'

/** The window's frame (RC-spec §3): a non-modal dialog labelled by the conversation's name, with Minimize, Open full page and Close. */
function Shell({
  id,
  name,
  avatar,
  subtitle,
  fullPage,
  onFocusedChange,
  children,
}: {
  id: string
  name: string
  avatar: ReactNode
  subtitle?: string
  fullPage: string
  /** Whether the focus is inside the window: what a message needs, besides the window being open, to count as read. */
  onFocusedChange: (focused: boolean) => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const titleId = useId()
  const frame = useRef<HTMLElement>(null)
  // The focus moves in when the window opens (to the box when there is one), and is not held: no trap.
  useFocusRequest(id, 'window', () => (frame.current?.querySelector<HTMLElement>('textarea') ?? frame.current)?.focus())

  useFocusRequest(id, 'frame', () => frame.current?.focus())

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    // Escape minimizes. Keys from a picker, a menu or a dialog that opened from inside (rendered elsewhere in the page) and
    // keys the field already used (the mention picker, an edit form) are theirs.
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
    event.preventDefault()
    dockStore.minimize(id, { focusHead: true })
  }

  return (
    <section
      ref={frame}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-slot="dock-window"
      data-chat={id}
      onKeyDown={onKeyDown}
      onFocus={() => onFocusedChange(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onFocusedChange(false)
      }}
      className={WINDOW}
    >
      <header className="flex min-h-[60px] shrink-0 items-center gap-1 border-b border-line ps-3 pe-1">
        {avatar}
        <div className="flex min-w-0 flex-1 flex-col ps-2">
          <p id={titleId} dir={textDirection(name, uiDir)} className="m-0 truncate text-label">
            {name}
          </p>
          {subtitle ? <p className="m-0 truncate text-small text-muted">{subtitle}</p> : null}
        </div>
        <Button variant="ghost" size="icon" onClick={() => dockStore.minimize(id, { focusHead: true })}>
          <MinusIcon aria-hidden />
          <span className="sr-only">{t('dock.minimize')}</span>
        </Button>
        <Link to={fullPage} onClick={() => dockStore.close(id)} className={buttonVariants({ variant: 'ghost', size: 'icon' })}>
          <ExpandIcon aria-hidden />
          <span className="sr-only">{t('dock.openFull')}</span>
        </Link>
        <Button variant="ghost" size="icon" onClick={() => dockStore.close(id, { focusNext: true })}>
          <XIcon aria-hidden />
          <span className="sr-only">{t('dock.close')}</span>
        </Button>
      </header>
      {children}
    </section>
  )
}

function Loading() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('chat.thread.loading')} className="flex flex-1 flex-col gap-3 p-4">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="ms-auto h-10 w-1/2" />
      <Skeleton className="h-16 w-3/5" />
    </div>
  )
}

function Problem({ offline, onRetry }: { offline: boolean; onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <div role={offline ? 'status' : 'alert'} className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="m-0 text-body text-muted">{offline ? t('states.offline') : t('states.loadError')}</p>
      <Button variant="secondary" onClick={onRetry}>
        {t('states.retry')}
      </Button>
    </div>
  )
}

function ConversationWindow({ id }: { id: string }) {
  const { t } = useTranslation()
  const conversation = useConversation(id)
  const messages = useMessages(id)
  const [focused, setFocused] = useState(false)
  const onlineFriends = useOnlineFriends()
  const current = useCurrentUser()
  const keptMe = useRef<User | undefined>(undefined)
  if (current) keptMe.current = current
  const me = current ?? keptMe.current
  // Opened by an unsent thread's first send: the draft and the cursor come with it, as on the thread page. Opened by a
  // person just now: the cursor goes to the box once it is there.
  const [arrival] = useState(() => ({ draftFrom: takeHandoff(id), focus: hasPendingFocus(id, 'window') }))
  // Offline the hooks give no data: the window stays as it was last seen, like the thread page.
  const last = useRef<ConversationWire | undefined>(undefined)
  if (conversation.data) last.current = conversation.data
  const conv = conversation.data ?? (conversation.status === 'offline' ? last.current : undefined)
  const gone = conversation.status === 'error' && conversation.error instanceof DataError && conversation.error.code === 'not_found'
  useEffect(() => {
    if (gone) dockStore.close(id)
  }, [gone, id])

  const name = conv ? conversationName(conv, t) : ''
  const online = !!conv && conv.kind === 'direct' && (onlineFriends.data && conv.other ? onlineFriends.data.includes(conv.other.id) : conv.online === true)
  const count = conv?.members.filter((m) => m.active && !m.blocked).length ?? 0
  const subtitle = conv?.kind === 'group' ? t('chat.thread.members', { count }) : online ? t('messages.online') : undefined
  const other = conv?.kind === 'direct' ? (conv.other ?? conv.members.find((m) => m.userId !== me?.id)?.user) : undefined

  let body: ReactNode
  if (gone) body = null
  else if (!conv && (conversation.status === 'error' || conversation.status === 'offline')) body = <Problem offline={conversation.status === 'offline'} onRetry={conversation.refetch} />
  else if (!conv || !me) body = <Loading />
  else
    body = (
      <ThreadBody
        conversationId={conv.id}
        kind={conv.kind}
        me={me}
        messages={messages}
        members={conv.members}
        viewer
        dock
        focused={focused}
        footer={
          conv.readOnly ? (
            <ReadOnlyFooter reason={conv.readOnly} other={other} />
          ) : (
            <ComposerSlot target={{ conversationId: conv.id }} members={conv.members} me={me} autoFocus={arrival.focus || arrival.draftFrom !== undefined} draftFrom={arrival.draftFrom} />
          )
        }
      />
    )
  return (
    <Shell
      id={id}
      name={name || t('nav.messages')}
      avatar={conv ? <ConversationAvatar row={conv} name={name} online={online} /> : <Skeleton className="size-11 rounded-pill" />}
      subtitle={subtitle}
      fullPage={`/messages/${encodeURIComponent(id)}`}
      onFocusedChange={setFocused}
    >
      {body}
    </Shell>
  )
}

/** A friend's unsent thread (RC-spec §1) in a window: its first send makes the conversation, and the window becomes that conversation's. */
function UnsentWindow({ id, handle }: { id: string; handle: string }) {
  const { t } = useTranslation()
  const { person, loading, online } = useDockEntry(id, undefined)
  const current = useCurrentUser()
  const keptMe = useRef<User | undefined>(undefined)
  if (current) keptMe.current = current
  const me = current ?? keptMe.current
  const [focused, setFocused] = useState(false)
  const [autoFocus] = useState(() => hasPendingFocus(id, 'window'))
  return (
    <Shell
      id={id}
      name={person?.displayName ?? t('nav.messages')}
      avatar={person ? <ConversationAvatar row={{ kind: 'direct', avatars: [person] }} name={person.displayName} online={online} /> : <Skeleton className="size-11 rounded-pill" />}
      fullPage={`/messages/to/${encodeURIComponent(handle)}`}
      onFocusedChange={setFocused}
    >
      {person && me ? <UnsentBody id={id} person={person} me={me} autoFocus={autoFocus} focused={focused} /> : loading ? <Loading /> : null}
    </Shell>
  )
}

function UnsentBody({ id, person, me, autoFocus, focused }: { id: string; person: User; me: User; autoFocus: boolean; focused: boolean }) {
  const { direct, friend, messages, sentHere, notFriends } = useUnsentThread(person)
  const created = direct.data?.id
  // The conversation exists (the first send made it, or it was there all along): this window becomes its window.
  useEffect(() => {
    if (created) dockStore.replace(id, created, sentHere ? { draftFrom: `to:${person.id}` } : undefined)
  }, [created, id, person.id, sentHere])
  if (direct.status === 'error' || direct.status === 'offline') return <Problem offline={direct.status === 'offline'} onRetry={direct.refetch} />
  if (direct.status === 'loading' || friend.status === 'loading' || created) return <Loading />
  return (
    <ThreadBody
      kind="direct"
      me={me}
      messages={messages}
      members={[]}
      extraPeople={[person]}
      dock
      focused={focused}
      footer={person.blocked ? <ReadOnlyFooter reason="blocked" /> : notFriends ? <ReadOnlyFooter reason="never_friends" other={person} /> : <ComposerSlot target={{ userId: person.id }} person={person} me={me} autoFocus={autoFocus} />}
    />
  )
}

/** One chat window of the dock (RC-spec §3): a conversation, or a friend's unsent thread (`to:<handle>`). */
export function DockWindow({ id }: { id: string }) {
  const handle = unsentHandle(id)
  return handle === undefined ? <ConversationWindow id={id} /> : <UnsentWindow id={id} handle={handle} />
}

