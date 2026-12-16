import { useCallback, useId, useMemo, useRef, useState, type ElementType, type FormEvent } from 'react'
import { ChevronLeftIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import type { ConversationWire, MemberWire } from '@shared/chat-api.ts'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { CHAT_LIMITS, countsTowardLimit } from '@shared/rules/chat.ts'
import { NotFoundPage } from '@/app/NotFoundPage'
import { useBreakpoint } from '@/app/useBreakpoint'
import { Avatar } from '@/components/Avatar'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { DataError, charCount, useCurrentUser, useData, useFriends } from '@/data'
import { useConversation } from '@/data/chat-hooks'
import type { User } from '@/data/types'
import { BLEED } from '@/features/profile/styles'
import { isolate } from '@/lib/bidi'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { groupErrorText } from './group-errors'
import { MemberPicker } from './MemberPicker'
import { useKept } from './useKept'

/** A small label for a member: Owner, Blocked, Your account. */
function Tag({ children }: { children: string }) {
  return <span className="rounded-pill bg-surface px-2 py-0.5 text-small text-muted">{children}</span>
}

/** The group's name, and for the owner Rename: the name turns into a field with Save and Cancel. */
function NameSection({ conversation, canRename, Heading }: { conversation: ConversationWire; canRename: boolean; Heading: ElementType }) {
  const { t } = useTranslation()
  const { chat } = useData()
  const uiDir = useUiDir()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const fieldId = useId()
  const name = conversation.name ?? ''
  const trimmed = draft.trim()
  const valid = trimmed !== '' && charCount(trimmed) <= CHAT_LIMITS.nameMax && trimmed !== name

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!valid || pending) return
    setPending(true)
    setError(undefined)
    try {
      await chat.rename(conversation.id, trimmed)
      setEditing(false)
    } catch (failure) {
      setError(groupErrorText(failure, t, 'chat.info.renameFailed'))
    } finally {
      setPending(false)
    }
  }

  if (editing) {
    return (
      <form onSubmit={save} noValidate className="flex flex-col gap-2">
        <label htmlFor={fieldId} className="text-label">
          {t('chat.info.name')}
        </label>
        <Input id={fieldId} dir="auto" autoFocus autoComplete="off" value={draft} onChange={(event) => setDraft(event.target.value)} />
        {charCount(trimmed) > CHAT_LIMITS.nameMax ? (
          <p className="m-0 text-meta text-danger">{t('chat.newGroup.nameTooLong', { max: CHAT_LIMITS.nameMax })}</p>
        ) : null}
        {error ? (
          <p role="alert" className="m-0 text-meta font-medium text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={!valid || pending}>
            {t('common.save')}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    )
  }
  return (
    <div className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Heading className="m-0 text-meta font-normal text-muted">{t('chat.info.name')}</Heading>
        <p dir={textDirection(name, uiDir)} className="m-0 text-heading break-words">
          {name}
        </p>
      </div>
      {canRename ? (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setDraft(name)
            setError(undefined)
            setEditing(true)
          }}
        >
          {t('chat.info.rename')}
        </Button>
      ) : null}
    </div>
  )
}

/** One member: the face, the name, the handle and the labels; the owner can remove anyone but themself. */
function MemberRow({ member, me, canRemove, onRemove }: { member: MemberWire; me: string; canRemove: boolean; onRemove(member: MemberWire): void }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const { user } = member
  return (
    <li className="flex min-h-14 items-center gap-3">
      <Avatar name={user.displayName} handle={user.handle} {...avatarSources(user)} size={38} decorative />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span dir={textDirection(user.displayName, uiDir)} className="max-w-full truncate text-label">
            {user.displayName}
          </span>
          {member.role === 'owner' ? <Tag>{t('chat.info.owner')}</Tag> : null}
          {member.blocked ? <Tag>{t('chat.info.blocked')}</Tag> : null}
          {member.userId === me ? <Tag>{t('chat.info.you')}</Tag> : null}
        </span>
        <span dir="ltr" className="truncate text-start font-mono text-code text-muted">
          @{user.handle}
        </span>
      </div>
      {canRemove && member.userId !== me ? (
        <Button variant="secondary" size="sm" aria-label={t('chat.info.remove', { name: user.displayName })} onClick={() => onRemove(member)}>
          {t('chat.info.removeConfirm')}
        </Button>
      ) : null}
    </li>
  )
}

/** "Add people": the person's own friends who are not in the group, ticked and added one after the other. */
function AddSection({ conversation, me, seats }: { conversation: ConversationWire; me: User; seats: number }) {
  const { t } = useTranslation()
  const { chat } = useData()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const friends = useFriends(open ? me.id : '')
  // Offline the picks and the list stay; Add then says "You're offline".
  const list = useKept(friends.data, friends.status === 'offline')
  const inGroup = useMemo(() => new Set(conversation.members.filter((m) => m.active).map((m) => m.userId)), [conversation.members])
  const addable = useMemo(() => (list ?? []).filter((friend) => !inGroup.has(friend.id)), [list, inGroup])
  const room = Math.max(0, CHAT_LIMITS.groupMax - seats)

  const toggle = (id: string) =>
    setPicked((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else if (next.size < room) next.add(id)
      return next
    })

  async function submit() {
    if (pending || picked.size === 0) return
    setPending(true)
    setError(undefined)
    const rest = new Set(picked)
    try {
      for (const id of picked) {
        await chat.addMember(conversation.id, id)
        rest.delete(id)
      }
      setOpen(false)
    } catch (failure) {
      setError(groupErrorText(failure, t, 'chat.info.addFailed'))
    } finally {
      // Whoever was added is a member now; the others stay ticked so one more try finishes the job.
      setPicked(rest.size === picked.size ? picked : rest)
      setPending(false)
    }
  }

  if (!open) {
    return (
      <Button
        variant="secondary"
        onClick={() => {
          setPicked(new Set())
          setError(undefined)
          setOpen(true)
        }}
      >
        {t('chat.info.add')}
      </Button>
    )
  }
  let content
  if (list === undefined && friends.status === 'error') content = <ErrorState onRetry={friends.refetch} />
  else if (list === undefined && friends.status === 'offline') content = <OfflineState />
  else if (list === undefined) content = <Skeleton role="status" aria-label={t('chat.newGroup.loading')} className="h-14 w-full rounded-panel" />
  else if (addable.length === 0) content = <p className="m-0 text-body text-muted">{t('chat.info.addNone')}</p>
  else content = <MemberPicker friends={addable} selected={picked} onToggle={toggle} max={room} fullText={t('chat.newGroup.full', { max: CHAT_LIMITS.groupMax })} />
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
      <legend className="mb-1 p-0 text-name">{t('chat.info.add')}</legend>
      <p className="m-0 text-meta text-muted">{t('chat.info.addHint', { max: CHAT_LIMITS.groupMax })}</p>
      {content}
      {error ? (
        <p role="alert" className="m-0 text-meta font-medium text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button disabled={picked.size === 0 || pending} onClick={() => void submit()}>
          {t('chat.info.addSubmit', { count: picked.size })}
        </Button>
        <Button variant="secondary" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </Button>
      </div>
    </fieldset>
  )
}

/** Mute: the switch turns at once and goes back when the server refuses. */
function MuteRow({ conversation }: { conversation: ConversationWire }) {
  const { t } = useTranslation()
  const { chat } = useData()
  const [override, setOverride] = useState<boolean | null>(null)
  const [error, setError] = useState<string | undefined>()
  const labelId = useId()
  const hintId = useId()
  if (override !== null && override === conversation.muted) setOverride(null)
  const checked = override ?? conversation.muted

  async function set(on: boolean) {
    setOverride(on)
    setError(undefined)
    try {
      await chat.mute(conversation.id, on)
    } catch (failure) {
      setOverride(null)
      setError(groupErrorText(failure, t, 'chat.info.muteFailed'))
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-h-14 items-center gap-3">
        <div className="min-w-0 flex-1">
          <span id={labelId} className="block text-label">
            {t('chat.info.mute')}
          </span>
          <span id={hintId} className="block text-meta text-muted">
            {t('chat.info.muteHint')}
          </span>
        </div>
        <Switch aria-labelledby={labelId} aria-describedby={hintId} checked={checked} onCheckedChange={(on) => void set(on)} />
      </div>
      {error ? (
        <p role="alert" className="m-0 text-meta font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/**
 * What the info screen shows (RC-spec §5), the same in the dialog and on the page: the name (the owner renames), the members
 * (the owner removes), Add people (any member, their own friends), Mute and Leave. A person who is no longer in the group sees
 * the name and the members and no actions.
 */
function InfoBody({ conversation, me, Heading, onLeft }: { conversation: ConversationWire; me: User; Heading: ElementType; onLeft(): void }) {
  const { t } = useTranslation()
  const { chat } = useData()
  const membersId = useId()
  const membersRef = useRef<HTMLElement>(null)
  const [removing, setRemoving] = useState<MemberWire | null>(null)
  const [leaving, setLeaving] = useState(false)
  const mine = conversation.members.find((m) => m.userId === me.id)
  const active = mine?.active === true && conversation.readOnly !== 'left'
  const owner = active && conversation.myRole === 'owner'
  const shown = conversation.members.filter((m) => m.active)
  // Like the server's `remaining`: every other active seat counts, a blocked one too.
  const others = conversation.members.filter((m) => m.active && m.userId !== me.id).length
  const leaveBody = others === 0 ? t('chat.info.leaveLastBody') : owner ? t('chat.info.leaveOwnerBody') : t('chat.info.leaveBody')
  const seats = conversation.members.filter((m) => countsTowardLimit({ leftAt: m.active ? null : 'left', blocked: m.blocked })).length
  return (
    <div data-slot="conversation-info" className="flex flex-col gap-6">
      <NameSection conversation={conversation} canRename={owner} Heading={Heading} />
      <section aria-labelledby={membersId} className="flex flex-col gap-2">
        <Heading id={membersId} ref={membersRef} tabIndex={-1} className="m-0 text-name outline-none">
          {t('chat.info.membersHeading', { count: seats })}
        </Heading>
        <ul aria-labelledby={membersId} className="m-0 flex list-none flex-col p-0">
          {shown.map((member) => (
            <MemberRow key={member.userId} member={member} me={me.id} canRemove={owner} onRemove={setRemoving} />
          ))}
        </ul>
      </section>
      {active ? (
        <>
          <AddSection conversation={conversation} me={me} seats={seats} />
          <MuteRow conversation={conversation} />
          <Button variant="destructive" onClick={() => setLeaving(true)}>
            {t('chat.info.leave')}
          </Button>
        </>
      ) : (
        <p className="m-0 text-meta text-muted">{t('chat.readOnly.left')}</p>
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('chat.info.removeTitle', { name: isolate(removing?.user.displayName ?? '') })}
        body={t('chat.info.removeBody')}
        confirmLabel={t('chat.info.removeConfirm')}
        tone="danger"
        errorText={(error) => groupErrorText(error, t, 'chat.info.removeFailed')}
        finalFocus={membersRef}
        onConfirm={async () => {
          if (removing) await chat.removeMember(conversation.id, removing.userId)
        }}
        onOpenChange={(next) => !next && setRemoving(null)}
      />
      <ConfirmDialog
        open={leaving}
        title={t('chat.info.leaveTitle')}
        body={leaveBody}
        confirmLabel={t('chat.info.leaveConfirm')}
        tone="danger"
        errorText={(error) => groupErrorText(error, t, 'chat.info.leaveFailed')}
        onConfirm={async () => {
          await chat.removeMember(conversation.id, me.id)
          onLeft()
        }}
        onOpenChange={setLeaving}
      />
    </div>
  )
}

/** Closes the info screen to the thread it came from: Back when this app pushed it, else the thread itself. */
function useCloseInfo(conversationId: string): () => void {
  const navigate = useNavigate()
  const { key } = useLocation()
  const closed = useRef<string | null>(null)
  return useCallback(() => {
    // One close for each history entry: a double Escape must not go back twice.
    if (closed.current === key) return
    closed.current = key
    if (key !== 'default') void navigate(-1)
    else void navigate(`/messages/${encodeURIComponent(conversationId)}`, { replace: true })
  }, [navigate, key, conversationId])
}

/**
 * `/messages/:conversationId/info` (RC-spec §1, §5), a child route of the thread: from 640 px a dialog over the thread, which
 * stays mounted behind it (Back, Escape and Close all return to it, with its scroll position and what was typed); on a phone the
 * thread renders only this page. A direct chat has no info, so it opens the thread;
 * a conversation the person cannot see is the not-found page.
 */
export function ConversationInfo() {
  const { t } = useTranslation()
  const { conversationId = '' } = useParams()
  const navigate = useNavigate()
  const wide = useBreakpoint() === 'wide'
  const conversation = useConversation(conversationId)
  const current = useCurrentUser()
  const close = useCloseInfo(conversationId)
  // Offline the hooks give no data: the screen keeps what it last had, as the thread does.
  const offline = conversation.status === 'offline'
  const conv = useKept(conversation.data, offline)
  const me = useKept(current, offline)
  const leave = () => void navigate('/messages', { replace: true })

  // The thread (still mounted behind the dialog) shows the not-found page itself; a phone has only this page.
  if (conversation.status === 'error' && conversation.error instanceof DataError && conversation.error.code === 'not_found') return wide ? null : <NotFoundPage />
  if (conv?.kind === 'direct') return <Navigate replace to={`/messages/${encodeURIComponent(conv.id)}`} />
  const ready = conv !== undefined && me !== undefined

  if (wide) {
    return ready ? (
      <Dialog open onOpenChange={(next) => !next && close()}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('chat.info.title')}</DialogTitle>
          </DialogHeader>
          <InfoBody conversation={conv} me={me} Heading="h3" onLeft={leave} />
        </DialogContent>
      </Dialog>
    ) : null
  }

  let body
  if (ready) body = <InfoBody conversation={conv} me={me} Heading="h2" onLeft={leave} />
  else if (conversation.status === 'error') body = <ErrorState mascot="error" inCard onRetry={conversation.refetch} />
  else if (conversation.status === 'offline') body = <OfflineState mascot="offline" inCard onRetry={conversation.refetch} />
  else
    body = (
      <div role="status" aria-label={t('chat.info.loading')} className="flex flex-col gap-3">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    )
  return (
    <section data-slot="conversation-info-page" className={cn('mx-auto w-full max-w-[560px] rounded-card border border-line bg-bg text-ink shadow-card', BLEED)}>
      <title>{`${t('chat.info.title')} | ${t('app.name')}`}</title>
      <header className="flex min-h-[60px] items-center gap-2 border-b border-line px-2">
        <button type="button" aria-label={t('common.back')} onClick={close} className={buttonVariants({ variant: 'ghost', size: 'icon' })}>
          <ChevronLeftIcon aria-hidden className="size-5 rtl:-scale-x-100" />
        </button>
        <h1 className="m-0 text-heading">{t('chat.info.title')}</h1>
      </header>
      <div className="p-4">{body}</div>
    </section>
  )
}
