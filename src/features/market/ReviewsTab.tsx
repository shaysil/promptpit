import { useTranslation } from 'react-i18next'
import { ErrorState, OfflineState } from '@/components/DataStates'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/data'
import { useListingRatings } from '@/data/market-hooks'
import { RatingForm } from './RatingForm'
import { ReviewItem } from './ReviewItem'

/** The Reviews tab of a listing's page (MK-spec §5): the person's own rating form on top (not for the author), then the reviews, newest first. */
export function ReviewsTab({ postId, isAuthor }: { postId: string; isAuthor: boolean }) {
  const { t } = useTranslation()
  const me = useCurrentUser()
  const reviews = useListingRatings(postId)
  let list
  if (reviews.data) {
    list =
      reviews.data.length === 0 ? (
        <p className="m-0 py-2 text-center text-muted">{t('market.reviews.empty')}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {reviews.data.map((rating) => (
            <ReviewItem key={rating.user.id} rating={rating} />
          ))}
          {reviews.hasMore ? (
            <Button variant="secondary" size="sm" className="self-center" onClick={reviews.loadMore} disabled={reviews.loadingMore}>
              {t('market.reviews.loadMore')}
            </Button>
          ) : null}
          {reviews.loadMoreError ? (
            <p role="alert" className="m-0 text-meta text-danger">
              {t('market.reviews.failed')}
            </p>
          ) : null}
        </div>
      )
  } else if (reviews.status === 'offline') list = <OfflineState onRetry={reviews.refetch} />
  else if (reviews.status === 'error') list = <ErrorState onRetry={reviews.refetch} />
  else list = <Skeleton role="status" aria-label={t('market.reviews.loading')} className="h-16" />
  return (
    <div className="flex flex-col gap-3">
      {me && !isAuthor ? <RatingForm postId={postId} /> : null}
      {list}
    </div>
  )
}
