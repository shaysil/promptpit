import { WifiOffIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

/** A data screen with no connection (SPEC §6.13): a clear message instead of stale data. */
export function OfflineState() {
  const { t } = useTranslation()
  return (
    <div role="status" className="flex flex-col items-center gap-3 px-4 py-12 text-center text-muted">
      <WifiOffIcon aria-hidden className="size-8" />
      <p>{t('states.offline')}</p>
    </div>
  )
}

/** A read that failed, with Retry. */
export function ErrorState({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
      <p role="alert">{t('states.loadError')}</p>
      <Button variant="secondary" onClick={onRetry}>
        {t('states.retry')}
      </Button>
    </div>
  )
}
