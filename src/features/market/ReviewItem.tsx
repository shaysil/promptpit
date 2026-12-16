import { useState } from 'react'
import { Trash2Icon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Avatar } from '@/components/Avatar'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { useCurrentUser } from '@/data'
import type { RatingWire } from '@/data'
import { useRemoveRating } from '@/data/market-hooks'
import { isolate } from '@/lib/bidi'
import { shortAgo } from '@/lib/time'
import { useUiDir } from '@/lib/useUiDir'
import { RatingStars } from './RatingStars'

/**
 * One review (MK-spec §4): avatar, name, stars, time, "edited" and the text, whose direction follows its letters (§9). The admin
 * can delete another person's review, which removes the whole rating (MK ruling 6); people remove their own in the rating form.
 */
export function ReviewItem({ rating }: { rating: RatingWire }) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const me = useCurrentUser()
  const removeRating = useRemoveRating()
  const [confirming, setConfirming] = useState(false)
  const { user } = rating
  const canDelete = me?.role === 'admin' && me.id !== user.id
  return (
    <article data-slot="review" className="flex min-w-0 gap-2.5">
      <Avatar name={user.displayName} handle={user.handle} {...avatarSources(user)} size={32} decorative />
      <div className="min-w-0 flex-1 rounded-panel bg-surface px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-2">
          <Link to={`/u/${encodeURIComponent(user.handle)}`} dir={textDirection(user.displayName, uiDir)} className="relative max-w-full text-label break-words hit-area">
            {user.displayName}
          </Link>
          <RatingStars value={rating.stars} />
          <time dateTime={rating.createdAt} className="text-small text-muted">
            {shortAgo(rating.createdAt, t, i18n.language)}
          </time>
          {rating.editedAt ? <span className="text-small text-muted">{t('market.reviews.edited')}</span> : null}
        </div>
        {rating.review ? (
          <p dir={textDirection(rating.review, uiDir)} className="m-0 mt-1 text-body break-words whitespace-pre-wrap">
            {rating.review}
          </p>
        ) : null}
      </div>
      {canDelete ? (
        <>
          <Button variant="ghost" size="icon" className="shrink-0 text-muted" aria-label={t('market.reviews.delete', { name: isolate(user.displayName) })} onClick={() => setConfirming(true)}>
            <Trash2Icon aria-hidden />
          </Button>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={t('market.reviews.deleteTitle')}
            body={t('market.reviews.deleteBody')}
            confirmLabel={t('common.delete')}
            tone="danger"
            onConfirm={() => removeRating(rating.postId, user.id)}
          />
        </>
      ) : null}
    </article>
  )
}
