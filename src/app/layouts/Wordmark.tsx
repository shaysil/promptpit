import { Link, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { LogoMark } from '@/components/LogoMark'
import { scrollTopIfHome } from './scrollHome'

/** The mark and the name, the part of the logo that is the same with or without a link. */
function WordmarkContent() {
  const { t } = useTranslation()
  return (
    <>
      <LogoMark className="size-[1.2em]" />
      {t('app.name')}
    </>
  )
}

/**
 * The PromptPit logo: the Ring P mark (SPEC §6.13) before the wordmark (SPEC §7.2: the `wordmark` role, Rubik 23 / 800).
 * Latin, so it never mirrors. The mark is decorative; the link's name is the app name.
 */
export function Wordmark({ className }: { className?: string }) {
  const { pathname } = useLocation()
  return (
    <Link
      to="/"
      dir="ltr"
      onClick={(e) => scrollTopIfHome(e, pathname)}
      className={cn('inline-flex min-h-11 items-center gap-1.5 text-title', className)}
    >
      <WordmarkContent />
    </Link>
  )
}

/**
 * The same logo as plain text, for a screen that must hold nothing focusable (the app-start loading screen, a status
 * region). Left-to-right on its own, so it never mirrors; its place in the row follows the page direction.
 */
export function WordmarkStatic({ className }: { className?: string }) {
  return (
    <span dir="ltr" className={cn('inline-flex min-h-11 items-center gap-1.5 text-title', className)}>
      <WordmarkContent />
    </span>
  )
}
