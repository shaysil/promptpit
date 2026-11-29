import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

/** The PromptPit wordmark (SPEC §7.2: Archivo wdth 125, weight 850). Latin, so it never mirrors. */
export function Wordmark({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <Link
      to="/"
      dir="ltr"
      className={cn(
        'inline-flex min-h-11 items-center text-[22px] leading-none font-[850] tracking-[-0.015em] wdth-125',
        className,
      )}
    >
      {t('app.name')}
    </Link>
  )
}
