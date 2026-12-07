import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

/** The PromptPit wordmark (SPEC §7.2: the `wordmark` role, Rubik 23 / 800). Latin, so it never mirrors. */
export function Wordmark({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <Link to="/" dir="ltr" className={cn('inline-flex min-h-11 items-center text-wordmark', className)}>
      {t('app.name')}
    </Link>
  )
}
