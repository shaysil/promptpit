import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useBreakpoint } from '@/app/useBreakpoint'

/**
 * Placeholder screen (M1.4). The real one replaces this body. On phones /compose is full screen
 * (no top bar, no bottom nav), so it carries its own Close: Back when this app has history
 * (`location.key` is 'default' only for the entry the tab loaded on), the feed otherwise.
 */
export function ComposerPage() {
  const { t } = useTranslation()
  const bp = useBreakpoint()
  const navigate = useNavigate()
  const { key } = useLocation()
  const close = () => void (key !== 'default' ? navigate(-1) : navigate('/'))
  return (
    <>
      {bp === 'phone' ? (
        <div className="mb-2 flex">
          <Button variant="ghost" size="icon" aria-label={t('common.close')} onClick={close}>
            <X className="size-5" aria-hidden />
          </Button>
        </div>
      ) : null}
      <PageHeader title={t('composer.title')} />
    </>
  )
}
