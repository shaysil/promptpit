import { useRef, type ReactNode } from 'react'
import { ChevronLeftIcon, InfoIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation, useOutlet, useParams } from 'react-router'
import type { ConversationWire } from '@shared/chat-api.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { useBreakpoint, useThreeColumns } from '@/app/useBreakpoint'
import { NotFoundPage } from '@/app/NotFoundPage'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useCurrentUser, useOnlineFriends } from '@/data'
import { useConversation, useMessages } from '@/data/chat-hooks'
import { useUserByHandle } from '@/data/screen-hooks'
import type { User } from '@/data/types'
import { BLEED } from '@/features/profile/styles'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { ConversationAvatar } from './ConversationAvatar'
import { conversationName } from './preview'
import { ComposerSlot, ReadOnlyFooter, ThreadBody, useUnsentThread } from './ThreadBody'
import { useKept } from './useKept'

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

/** `/messages/:conversationId` (RC-spec §1, §4). A conversation the person cannot see is the not-found page. */
function ConversationThread({ id }: { id: string }) {
  const { t } = useTranslation()
  const conversation = useConversation(id)
  const messages = useMessages(id)
  const onlineFriends = useOnlineFriends()
  const { hash } = useLocation()
  const anchor = hash.startsWith('#m-') ? decodeURIComponent(hash.slice(3)) : undefined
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
      <ThreadBody
        conversationId={conv.id}
        kind={conv.kind}
        me={me}
        messages={messages}
        members={conv.members}
        viewer
        anchor={anchor}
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
  const found = useUserByHandle(handle)
  const current = useCurrentUser()
  // Offline the hooks give no data: the screen stays as the person last saw it, so a first message can still be queued (RC-spec §8).
  const offline = found.status === 'offline'
  // `null` (nobody has this handle) is kept too: the not-found page stays when the device goes offline.
  const keptPerson = useKept(found.data, offline)
  const me = useKept(current, offline)
  const person = { ...found, data: keptPerson ?? found.data, status: keptPerson !== undefined && offline ? ('ready' as const) : found.status }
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
  const { direct, friend, messages, sentHere, online, notFriends } = useUnsentThread(person)
  // A first message was sent from this screen (not an old conversation just opened): the box keeps the cursor on the next screen.
  if (direct.data) return <Navigate replace state={{ focusComposer: sentHere, draftFrom: `to:${person.id}` }} to={`/messages/${encodeURIComponent(direct.data.id)}`} />
  if (direct.status === 'error' || direct.status === 'offline') {
    return (
      <Problem>
        {direct.status === 'error' ? <ErrorState mascot="error" inCard onRetry={direct.refetch} /> : <OfflineState mascot="offline" inCard onRetry={direct.refetch} />}
      </Problem>
    )
  }
  if (direct.status === 'loading' || friend.status === 'loading') return <ThreadSkeleton />
  return (
    <Frame>
      <Header avatar={<ConversationAvatar row={{ kind: 'direct', avatars: [person] }} name={person.displayName} online={online} />} name={person.displayName} subtitle={online ? t('messages.online') : undefined} />
      <ThreadBody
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
