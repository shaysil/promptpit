import { useTranslation } from 'react-i18next'
import { Mascot } from '@/design/Mascot'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

export function FormSkeleton() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('auth.loading')} className="flex flex-col gap-3">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-12 w-full rounded-panel" />
      <Skeleton className="h-12 w-full rounded-panel" />
    </div>
  )
}

/** No connection and no signed-in person to show the app to. It goes away by itself once back online. */
export function OfflineNotice() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-page p-4 text-center text-ink">
      <Mascot expression="offline" size={170} className="h-auto w-[170px] sm:w-[200px]" />
      <p role="status" className="m-0 max-w-[300px] text-heading">
        {t('auth.error.offline')}
      </p>
    </div>
  )
}

export function SessionError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-page p-4 text-center text-ink">
      <p role="alert">{t('auth.sessionError')}</p>
      <Button onClick={onRetry}>{t('auth.retry')}</Button>
    </div>
  )
}
