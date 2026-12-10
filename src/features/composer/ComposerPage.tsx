import { XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { useBreakpoint } from '@/app/useBreakpoint'
import { Composer } from './Composer'
import { postTypeParam } from './type-param'

/**
 * `/compose` (SPEC §6.1): full screen on phones, with its own Close (no top bar, no tab bar). From 640 px the composer
 * is a dialog over a page, so a direct load of `/compose` there goes to the feed with the dialog open.
 * Close is Back when this app has history (`location.key` is 'default' only for the entry the tab loaded on), the
 * feed otherwise (in place of this entry).
 */
export function ComposerPage() {
  const { t } = useTranslation()
  const bp = useBreakpoint()
  const navigate = useNavigate()
  const { key } = useLocation()
  const [params] = useSearchParams()
  const type = postTypeParam(params.get('type'))
  // A direct load replaces the screen with the feed, so Back from the feed does not come back to the composer.
  const close = () => void (key !== 'default' ? navigate(-1) : navigate('/', { replace: true }))

  if (bp !== 'phone') {
    return <Navigate replace to={`/?view=compose${type ? `&type=${type}` : ''}`} />
  }
  // A white page, full-bleed past AppLayout's 10 px gutter and its top and bottom padding (like the phone post card).
  return (
    <div className="-mx-2.5 -mt-3 -mb-6 flex min-h-dvh flex-col gap-3 bg-bg px-4 pt-1 pb-3">
      <title>{`${t('composer.title')} | ${t('app.name')}`}</title>
      <div className="-ms-2 flex items-center gap-1">
        <Button variant="ghost" size="icon" aria-label={t('common.close')} onClick={close}>
          <XIcon className="size-5" aria-hidden />
        </Button>
        <h1 className="text-heading">{t('composer.title')}</h1>
      </div>
      <Composer initialType={type} onDone={close} pinned />
    </div>
  )
}
