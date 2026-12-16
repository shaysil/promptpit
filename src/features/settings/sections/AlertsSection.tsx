import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { DataError, useCurrentUser, useData, type AlertPrefs } from '@/data'
import { useAlertPrefs } from '@/data/screen-hooks'
import { SettingsSection } from './SettingsSection'

const TYPES = ['like', 'comment', 'mention', 'friend_request', 'friend_accept', 'friend_post', 'listing_saved', 'listing_reviewed'] as const
type AlertType = (typeof TYPES)[number]

/** A switch per alert type (SPEC §6.10, §6.11; Mentions, IM-spec §5, is on until it is turned off). An alert type that is off creates no alerts for you, on the server. */
export function AlertsSection() {
  const { t } = useTranslation()
  const { prefs } = useData()
  const me = useCurrentUser()
  const alerts = useAlertPrefs()
  // The types with a request out: the switch has already turned (the cache is optimistic), and a second press on the
  // same type waits for the first.
  const [busy, setBusy] = useState<ReadonlySet<AlertType>>(new Set())

  const set = async (type: AlertType, value: boolean) => {
    if (!me || busy.has(type)) return
    setBusy((now) => new Set(now).add(type))
    try {
      await prefs.setAlerts(me.id, { [type]: value })
    } catch (error) {
      toast.error(t(error instanceof DataError && error.code === 'offline' ? 'auth.error.offline' : 'common.actionFailed'))
    }
    setBusy((now) => {
      const next = new Set(now)
      next.delete(type)
      return next
    })
  }

  return (
    <SettingsSection id="alerts" title={t('alerts.title')} hint={t('settings.alerts.hint')}>
      {alerts.status === 'offline' ? (
        <OfflineState />
      ) : alerts.status === 'error' ? (
        <ErrorState onRetry={alerts.refetch} />
      ) : alerts.data === undefined ? (
        // As tall as the rows, so the cards below do not move when they arrive.
        <div role="status" aria-label={t('auth.loading')} className="flex flex-col">
          {TYPES.map((type) => (
            <div key={type} className="flex min-h-14 items-center border-t border-line py-2 first:border-t-0">
              <Skeleton className="h-6 w-full rounded-panel" />
            </div>
          ))}
        </div>
      ) : (
        <ul>
          {TYPES.map((type) => (
            <AlertRow key={type} type={type} prefs={alerts.data!} onChange={(value) => void set(type, value)} />
          ))}
        </ul>
      )}
    </SettingsSection>
  )
}

function AlertRow({ type, prefs, onChange }: { type: AlertType; prefs: AlertPrefs; onChange: (value: boolean) => void }) {
  const { t } = useTranslation()
  const id = `alert-${type}`
  return (
    <li className="flex min-h-14 items-center gap-3 border-t border-line py-2 first:border-t-0">
      <span id={id} className="min-w-0 flex-1 text-label">
        {t(`settings.alerts.${type}`)}
      </span>
      <Switch aria-labelledby={id} checked={prefs[type]} onCheckedChange={onChange} />
    </li>
  )
}
