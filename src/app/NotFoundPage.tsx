import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/PageHeader'
import { buttonVariants } from '@/components/ui/button'

/** Catch-all route (SPEC §6.1): says what happened and offers the way back to the feed. */
export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-start gap-4">
      <PageHeader title={t('notFound.title')} placeholder={false} />
      <p className="max-w-prose">{t('notFound.body')}</p>
      <Link to="/" className={buttonVariants()}>
        {t('notFound.backToFeed')}
      </Link>
    </div>
  )
}
