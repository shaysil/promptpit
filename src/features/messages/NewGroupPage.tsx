import { useId, useState, type FormEvent } from 'react'
import { ChevronLeftIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { CHAT_LIMITS } from '@shared/rules/chat.ts'
import { useThreeColumns } from '@/app/useBreakpoint'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { charCount, useCurrentUser, useData, useFriends } from '@/data'
import { BLEED } from '@/features/profile/styles'
import { cn } from '@/lib/utils'
import { groupErrorText } from './group-errors'
import { MemberPicker } from './MemberPicker'
import { useKept } from './useKept'

/** Others a new group can have: the 20 seats less the creator's. */
const MAX_OTHERS = CHAT_LIMITS.groupMax - 1

/**
 * `/messages/new` (RC-spec §5): name the group (1 to 60 characters) and pick at least 2 and at most 19 friends; the creator is
 * the owner and the 20th seat. Create stays disabled until both hold, and says what is missing. A refusal from the server is
 * shown in words and the form keeps what was typed.
 */
export function NewGroupPage() {
  const { t } = useTranslation()
  const { chat } = useData()
  const navigate = useNavigate()
  const panes = useThreeColumns()
  const me = useCurrentUser()
  const friends = useFriends(me?.id ?? '')
  // Going offline keeps the form as it is: the name and the picks stay, and Create says "You're offline".
  const list = useKept(friends.data, friends.status === 'offline')
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const nameId = useId()
  const hintId = useId()

  const trimmed = name.trim()
  const used = charCount(trimmed)
  const tooLong = used > CHAT_LIMITS.nameMax
  const enough = picked.size >= CHAT_LIMITS.groupMinFriends
  const ready = trimmed !== '' && !tooLong && enough

  const toggle = (id: string) =>
    setPicked((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else if (next.size < MAX_OTHERS) next.add(id)
      return next
    })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!ready || pending) return
    setPending(true)
    setError(undefined)
    try {
      const group = await chat.createGroup(trimmed, [...picked])
      void navigate(`/messages/${encodeURIComponent(group.id)}`, { replace: true })
    } catch (failure) {
      setError(groupErrorText(failure, t, 'chat.newGroup.createFailed'))
      setPending(false)
    }
  }

  let body
  if (list === undefined && friends.status === 'error') body = <ErrorState mascot="error" inCard onRetry={friends.refetch} />
  else if (list === undefined && friends.status === 'offline') body = <OfflineState mascot="offline" inCard onRetry={friends.refetch} />
  else if (list === undefined) {
    body = (
      <div role="status" aria-label={t('chat.newGroup.loading')} className="flex flex-col gap-3 p-4">
        <Skeleton className="h-12 w-full rounded-panel" />
        <Skeleton className="h-14 w-full rounded-panel" />
        <Skeleton className="h-14 w-full rounded-panel" />
      </div>
    )
  } else if (list.length < CHAT_LIMITS.groupMinFriends) {
    body = (
      <EmptyState
        mascot="rest"
        inCard
        title={t('chat.newGroup.needFriendsTitle')}
        hint={t('chat.newGroup.needFriendsHint', { min: CHAT_LIMITS.groupMinFriends })}
        action={
          <Link to="/people" className={buttonVariants()}>
            {t('messages.findFriends')}
          </Link>
        }
      />
    )
  } else {
    body = (
      <form onSubmit={submit} noValidate className="flex flex-col gap-5 p-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameId} className="text-label">
            {t('chat.newGroup.nameLabel')}
          </label>
          <Input
            id={nameId}
            dir="auto"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('chat.newGroup.namePlaceholder')}
            aria-invalid={tooLong || undefined}
            aria-describedby={tooLong ? hintId : undefined}
            autoComplete="off"
          />
          <p id={hintId} className={cn('m-0 text-meta', tooLong ? 'text-danger' : 'text-muted')}>
            {tooLong ? t('chat.newGroup.nameTooLong', { max: CHAT_LIMITS.nameMax }) : t('chat.newGroup.nameCount', { used, max: CHAT_LIMITS.nameMax })}
          </p>
        </div>
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 p-0 text-label">{t('chat.newGroup.friendsLabel')}</legend>
          <p className="m-0 text-meta text-muted">
            {t('chat.newGroup.friendsHint', { min: CHAT_LIMITS.groupMinFriends, max: MAX_OTHERS })}
          </p>
          <MemberPicker
            friends={list}
            selected={picked}
            onToggle={toggle}
            max={MAX_OTHERS}
            fullText={t('chat.newGroup.full', { max: CHAT_LIMITS.groupMax })}
          />
        </fieldset>
        {error ? (
          <p role="alert" className="m-0 text-meta font-medium text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={!ready || pending} aria-describedby={ready ? undefined : `${hintId}-create`}>
            {pending ? t('chat.newGroup.creating') : t('chat.newGroup.create')}
          </Button>
          {ready ? null : (
            <p id={`${hintId}-create`} className="m-0 text-meta text-muted">
              {t('chat.newGroup.createHint', { min: CHAT_LIMITS.groupMinFriends })}
            </p>
          )}
        </div>
      </form>
    )
  }

  return (
    <section
      data-slot="new-group"
      className={cn('mx-auto w-full max-w-[560px] rounded-card border border-line bg-bg text-ink shadow-card', BLEED)}
    >
      <title>{`${t('chat.newGroup.title')} | ${t('app.name')}`}</title>
      <header className="flex min-h-[60px] items-center gap-2 border-b border-line px-2">
        {panes ? null : (
          <Link to="/messages" aria-label={t('common.back')} className={buttonVariants({ variant: 'ghost', size: 'icon' })}>
            <ChevronLeftIcon aria-hidden className="size-5 rtl:-scale-x-100" />
          </Link>
        )}
        <h1 className={cn('m-0 text-heading', panes && 'ps-2')}>{t('chat.newGroup.title')}</h1>
      </header>
      {body}
    </section>
  )
}
