import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { CheckIcon, ChevronDownIcon, UserCheckIcon, UserMinusIcon, UserPlusIcon, XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useCurrentUser, useData } from '@/data'
import { useFriendState } from '@/data/screen-hooks'
import { isolate } from '@/lib/bidi'

/** Not `disabled`: a focused button that turns disabled drops the focus. */
const BUSY = 'aria-disabled:pointer-events-none aria-disabled:opacity-50'
/** The longest the buttons stay held after an action, when the state read again looks the same as before. */
const SETTLE_MS = 1500

const stateKey = (friend: { state: string; requestId?: string }) => `${friend.state}:${friend.requestId ?? ''}`

/**
 * The friend button and its states (SPEC §6.8): Add friend; Requested with Cancel request; Accept and Decline; Friends
 * with Unfriend behind a confirm dialog. Nothing for yourself. One action at a time, however fast the taps are.
 * `quiet` is for rows of people (NETWORK §5, §7): Add friend is neutral there, so a list is not a column of violet.
 * `blocked` (the person's `User.blocked`, SPEC §6.12) offers no Add friend and no Accept: a full-size button says "This account is
 * blocked" in its place, a quiet row shows nothing. Cancel request, Unfriend and Decline still work, so what exists can be ended.
 */
export function FriendButton({ userId, name, quiet, blocked }: { userId: string; name: string; quiet?: boolean; blocked?: boolean }) {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const { data: friend, status, refetch } = useFriendState(userId)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const inFlight = useRef(false)
  const box = useRef<HTMLDivElement>(null)
  const refocus = useRef(false)
  const firstButton = () => box.current?.querySelector('button')
  // The state the button showed when the action began, kept while the action is done but the new state is not on screen.
  const settling = useRef<{ from: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  const shown = useRef('')
  const key = friend ? stateKey(friend) : ''

  function release() {
    if (settling.current) clearTimeout(settling.current.timer)
    settling.current = null
    inFlight.current = false
    setBusy(false)
  }

  // The action resolves once the state was read again, but the render with it can come a moment later: the buttons stay
  // held until it shows, so a tap in that moment cannot act on the old state.
  useEffect(() => {
    shown.current = key
    if (settling.current && key !== settling.current.from) release()
  })
  useEffect(() => () => clearTimeout(settling.current?.timer), [])

  // An action replaces the button that was pressed: focus goes on to the one now in its place.
  useEffect(() => {
    if (!refocus.current || busy || confirming) return
    refocus.current = false
    if (!document.activeElement || document.activeElement === document.body) firstButton()?.focus()
  })

  if (!me) return null
  if (!friend) {
    if (status === 'error') {
      return (
        <Button variant="secondary" onClick={refetch}>
          {t('states.retry')}
        </Button>
      )
    }
    return status === 'loading' ? (
      <div role="status" aria-label={t('friend.loading')}>
        <Skeleton className="h-11 w-32 rounded-pill" />
      </div>
    ) : null
  }
  if (friend.state === 'self') return null

  async function run(action: () => Promise<unknown>) {
    if (inFlight.current) return
    inFlight.current = true
    refocus.current = true
    setBusy(true)
    const from = shown.current
    try {
      await action()
    } catch (error) {
      const offline = error instanceof DataError && error.code === 'offline'
      const blockedNow = error instanceof DataError && error.code === 'forbidden' && error.reason === 'blocked'
      toast.error(t(offline ? 'auth.error.offline' : blockedNow ? 'friend.blocked' : 'common.actionFailed'))
      return release()
    }
    if (shown.current !== from) return release()
    // Safety net: a state that did not change must not hold the buttons for good.
    settling.current = { from, timer: setTimeout(release, SETTLE_MS) }
  }

  const add = () =>
    run(async () => {
      // A request that crossed one of theirs is accepted at once: then there is nothing "sent" to report.
      const request = await data.friends.send(me.id, userId)
      if (request.status === 'pending') toast.success(t('friend.requestSent'))
    })

  if (blocked && friend.state === 'none') {
    return quiet ? null : (
      <p data-slot="friend-blocked" className="text-meta text-muted">
        {t('friend.blocked')}
      </p>
    )
  }

  const guard: ComponentProps<typeof Button> = { 'aria-disabled': busy || undefined, className: BUSY }

  return (
    <div ref={box} data-slot="friend-button" className="flex flex-wrap items-center gap-2">
      {friend.state === 'none' ? (
        <Button {...guard} variant={quiet ? 'secondary' : 'primary'} onClick={() => void add()}>
          <UserPlusIcon aria-hidden />
          {t('friend.add')}
        </Button>
      ) : null}
      {friend.state === 'incoming' ? (
        <>
          {blocked ? null : (
            <Button {...guard} onClick={() => void run(() => data.friends.accept(me.id, friend.requestId!))}>
              <CheckIcon aria-hidden />
              {t('friend.accept')}
            </Button>
          )}
          <Button {...guard} variant="secondary" onClick={() => void run(() => data.friends.decline(me.id, friend.requestId!))}>
            <XIcon aria-hidden />
            {t('friend.decline')}
          </Button>
        </>
      ) : null}
      {friend.state === 'outgoing' || friend.state === 'friends' ? (
        <DropdownMenu key={friend.state}>
          <DropdownMenuTrigger render={<Button {...guard} variant="secondary" />}>
            {friend.state === 'friends' ? <UserCheckIcon aria-hidden /> : null}
            {t(friend.state === 'friends' ? 'friend.friends' : 'friend.requested')}
            <ChevronDownIcon aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-40">
            {friend.state === 'friends' ? (
              <DropdownMenuItem variant="destructive" className="min-h-11" onClick={() => setConfirming(true)}>
                <UserMinusIcon aria-hidden />
                {t('friend.unfriend')}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem className="min-h-11" onClick={() => void run(() => data.friends.cancel(me.id, userId))}>
                <XIcon aria-hidden />
                {t('friend.cancel')}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {/* Outside the states: unfriending changes the state while the dialog is still open. */}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('friend.unfriendTitle', { name: isolate(name) })}
        body={t('friend.unfriendBody')}
        confirmLabel={t('friend.unfriend')}
        tone="danger"
        onConfirm={() => data.friends.unfriend(me.id, userId)}
        finalFocus={() => firstButton() ?? true}
      />
    </div>
  )
}
