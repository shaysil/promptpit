import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/toast'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { DataError, useData, usePrivacy } from '@/data'
import { SettingsSection } from './SettingsSection'

/**
 * "Show when I'm online" (RC-spec §4 Presence) and the line that chats are private between their members (§4, owner
 * decision 2026-12-11: the admin has no read path into chats). Off hides your status from your friends and theirs from
 * you. The switch turns at once; the repository puts it back when the server refuses.
 */
export function PrivacySection() {
  const { t } = useTranslation()
  const { presence } = useData()
  const privacy = usePrivacy()

  const set = async (value: boolean) => {
    try {
      await presence.setPrivacy(value)
    } catch (error) {
      toast.error(t(error instanceof DataError && error.code === 'offline' ? 'auth.error.offline' : 'common.actionFailed'))
    }
  }

  return (
    <SettingsSection id="privacy" title={t('settings.privacy.title')} hint={t('settings.privacy.hint')}>
      {privacy.status === 'offline' ? (
        <OfflineState />
      ) : privacy.status === 'error' ? (
        <ErrorState onRetry={privacy.refetch} />
      ) : privacy.data === undefined ? (
        // As tall as the row, so the cards below do not move when it arrives.
        <div role="status" aria-label={t('auth.loading')} className="flex min-h-14 items-center py-2">
          <Skeleton className="h-6 w-full rounded-panel" />
        </div>
      ) : (
        <div className="flex min-h-14 items-center gap-3 py-2">
          <div className="min-w-0 flex-1">
            <span id="privacy-show-online" className="block text-label">
              {t('settings.privacy.showOnline')}
            </span>
            <span id="privacy-show-online-hint" className="block text-meta text-muted">
              {t('settings.privacy.showOnlineHint')}
            </span>
          </div>
          <Switch
            aria-labelledby="privacy-show-online"
            aria-describedby="privacy-show-online-hint"
            checked={privacy.data.showOnline}
            onCheckedChange={(value) => void set(value)}
          />
        </div>
      )}
    </SettingsSection>
  )
}
