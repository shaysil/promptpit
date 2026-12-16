import { useEffect, useId, useRef, useState } from 'react'
import { CheckCheckIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toast } from '@/lib/toast'
import { NOTIFICATIONS_MAX, type NotificationWire } from '@shared/data-api.ts'
import { MAIN_ID } from '@/app/layouts/SkipLink'
import { EmptyState, ErrorState, OfflineState } from '@/components/DataStates'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DataError, useCurrentUser, useData, useUnreadCount, useUsers } from '@/data'
import { useNotifications } from '@/data/screen-hooks'
import type { User } from '@/data/types'
import { BLEED } from '@/features/profile/styles'
import { useFocusHandover } from '@/lib/useFocusHandover'
import { cn } from '@/lib/utils'
import { AlertItem } from './AlertItem'

function Loading() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('alerts.loading')} className="flex flex-col gap-3 max-sm:gap-2">
      {[0, 1, 2].map((n) => (
        <Skeleton key={n} className={cn('h-20 rounded-card', BLEED)} />
      ))}
    </div>
  )
}

/** Mounted only while something is unread; when it goes, the focus it had goes to the page. */
function MarkAll() {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const handover = useFocusHandover<HTMLDivElement>(() => document.getElementById(MAIN_ID))

  async function run() {
    if (!me || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      await data.notifications.markAllRead(me.id)
    } catch (error) {
      const offline = error instanceof DataError && error.code === 'offline'
      toast.error(t(offline ? 'auth.error.offline' : 'common.actionFailed'))
    }
    inFlight.current = false
    setBusy(false)
  }

  return (
    <div {...handover}>
      {/* Not `disabled`: a focused button that turns disabled drops the focus. */}
      <Button
        variant="text"
        aria-disabled={busy || undefined}
        className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
        onClick={() => void run()}
      >
        <CheckCheckIcon aria-hidden />
        {t('alerts.markAll')}
      </Button>
    </div>
  )
}

function Section({ title, alerts, people }: { title: string; alerts: NotificationWire[]; people: Map<string, User> }) {
  const { t } = useTranslation()
  const data = useData()
  const me = useCurrentUser()
  const id = useId()

  // Somebody who joined since the list of people was read.
  const unknown = (userId: string): User => ({
    id: userId,
    handle: '',
    displayName: t('feed.unknownAuthor'),
    role: 'member',
    locale: 'en',
    createdAt: '',
  })
  // The tap goes on to the post or profile either way; if this fails the alert simply stays unread.
  const open = (alert: NotificationWire) => {
    if (me && !alert.readAt) void data.notifications.markRead(me.id, alert.id).catch(() => {})
  }

  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-name max-sm:px-1.5">
        {title}
      </h2>
      <ul aria-labelledby={id} className="flex flex-col gap-3 max-sm:gap-2">
        {alerts.map((alert) => (
          <AlertItem
            key={alert.id}
            alert={alert}
            actors={alert.actorIds.map((userId) => people.get(userId) ?? unknown(userId))}
            onOpen={() => open(alert)}
          />
        ))}
      </ul>
    </section>
  )
}

/** `/alerts` (SPEC §6.10, §7.4, NETWORK §7): one centred column, the unread ones under New and the rest under Earlier. */
export function AlertsPage() {
  const { t } = useTranslation()
  const alerts = useNotifications(NOTIFICATIONS_MAX)
  const users = useUsers()
  const unreadCount = useUnreadCount()

  const people = new Map((users.data ?? []).map((person) => [person.id, person]))
  const missing = users.data
    ? [...new Set((alerts.data ?? []).flatMap((n) => n.actorIds).filter((id) => !people.has(id)))].join()
    : ''
  const refetchUsers = useRef(users.refetch)
  useEffect(() => {
    refetchUsers.current = users.refetch
  })
  useEffect(() => {
    if (missing) refetchUsers.current()
  }, [missing])

  let content
  let unread: NotificationWire[] = []
  if (alerts.status === 'offline' || users.status === 'offline') {
    content = (
      <OfflineState
        mascot="offline"
        onRetry={() => {
          alerts.refetch()
          users.refetch()
        }}
      />
    )
  } else if (alerts.status === 'error') content = <ErrorState mascot="error" onRetry={alerts.refetch} />
  else if (users.status === 'error') content = <ErrorState mascot="error" onRetry={users.refetch} />
  else if (!alerts.data || !users.data) content = <Loading />
  else if (alerts.data.length === 0) {
    content = (
      <EmptyState
        mascot="rest"
        title={t('alerts.empty')}
        hint={t('alerts.emptyHint')}
        action={
          <Link to="/people" className="inline-flex h-11 min-w-11 items-center text-label text-brand-text">
            {t('alerts.findPeople')}
          </Link>
        }
      />
    )
  } else {
    unread = alerts.data.filter((n) => !n.readAt)
    const read = alerts.data.filter((n) => n.readAt)
    content = (
      <>
        {unread.length ? <Section title={t('alerts.new')} alerts={unread} people={people} /> : null}
        {read.length ? <Section title={t('alerts.earlier')} alerts={read} people={people} /> : null}
      </>
    )
  }
  // The list holds at most NOTIFICATIONS_MAX: older unread ones still count, and can still be marked.
  const markable = unread.length > 0 || (unreadCount > 0 && alerts.data?.length === NOTIFICATIONS_MAX)

  return (
    <div data-slot="alerts" className="mx-auto flex w-full max-w-[760px] flex-col gap-4 max-sm:gap-2">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 max-sm:px-1.5">
        <PageHeader title={t('alerts.title')} placeholder={false} />
        {markable && alerts.status === 'ready' ? <MarkAll /> : null}
      </div>
      {content}
    </div>
  )
}
