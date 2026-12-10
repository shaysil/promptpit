import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/DataStates'
import { buttonVariants } from '@/components/ui/button'

/** Catch-all route (SPEC §6.1): says what happened and offers the way back to the feed, with Pit lost (MASCOT.md §3). */
export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <>
      <title>{`${t('notFound.title')} | ${t('app.name')}`}</title>
      <EmptyState
        mascot="lost"
        heading
        title={t('notFound.title')}
        hint={t('notFound.body')}
        action={
          <Link to="/" className={buttonVariants()}>
            {t('notFound.backToFeed')}
          </Link>
        }
      />
    </>
  )
}
