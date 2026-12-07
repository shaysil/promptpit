import { Link, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { LogoMark } from '@/components/LogoMark'
import { scrollTopIfHome } from './scrollHome'

/**
 * The PromptPit logo: the Ring P mark (SPEC §6.13) before the wordmark (SPEC §7.2: the `wordmark` role, Rubik 23 / 800).
 * Latin, so it never mirrors. The mark is decorative; the link's name is the app name.
 */
export function Wordmark({ className }: { className?: string }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  return (
    <Link
      to="/"
      dir="ltr"
      onClick={(e) => scrollTopIfHome(e, pathname)}
      className={cn('inline-flex min-h-11 items-center gap-1.5 text-title', className)}
    >
      <LogoMark className="size-[1.2em]" />
      {t('app.name')}
    </Link>
  )
}
