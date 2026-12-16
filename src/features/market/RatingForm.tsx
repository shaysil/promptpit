import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Stars } from '@shared/domain/types.ts'
import { MARKET } from '@shared/rules/market.ts'
import { charCount } from '@shared/domain/limits.ts'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { DataError } from '@/data'
import { useListing, useRateListing } from '@/data/market-hooks'
import { Counter } from '@/features/composer/fields/Field'
import { StarInput } from './RatingStars'

type Failure = 'market.reviews.rateFailed' | 'market.reviews.rateLimit' | 'market.reviews.gone'

function failureOf(error: unknown): Failure {
  if (error instanceof DataError && error.code === 'rate_limited') return 'market.reviews.rateLimit'
  if (error instanceof DataError && error.code === 'not_found') return 'market.reviews.gone'
  return 'market.reviews.rateFailed'
}

/**
 * The person's own rating of a listing, for anyone but its author (MK-spec §4): tap stars to rate at once (a change of stars
 * keeps the saved review), write a review and save it, or remove the whole rating. The rating shows at once and is taken back
 * when refused.
 */
export function RatingForm({ postId }: { postId: string }) {
  const { t } = useTranslation()
  const rating = useListing(postId).data?.viewerRating
  const { rate, unrate } = useRateListing()
  // What is typed; undefined until the person types, so the saved review shows as it arrives.
  const [typed, setTyped] = useState<string>()
  const [failure, setFailure] = useState<Failure>()
  const [busy, setBusy] = useState(false)
  const text = typed ?? rating?.review ?? ''
  const length = charCount(text.trim())
  const tooLong = length > MARKET.reviewMax
  const changed = text.trim() !== (rating?.review ?? '')

  async function run(action: () => Promise<unknown>, after?: () => void) {
    if (busy) return
    setBusy(true)
    setFailure(undefined)
    try {
      await action()
      after?.()
    } catch (error) {
      setFailure(failureOf(error))
    } finally {
      setBusy(false)
    }
  }

  const rateStars = (stars: Stars) => run(() => rate(postId, { stars, ...(rating?.review ? { review: rating.review } : {}) }))
  const saveReview = () => {
    const review = text.trim()
    return run(() => rate(postId, { stars: rating!.stars, ...(review ? { review } : {}) }), () => setTyped(undefined))
  }
  const remove = () => run(() => unrate(postId), () => setTyped(undefined))

  return (
    <form
      data-slot="rating-form"
      aria-label={t('market.reviews.yourRating')}
      onSubmit={(event) => {
        event.preventDefault()
        if (rating && changed && !tooLong) void saveReview()
      }}
      className="flex min-w-0 flex-col gap-2.5 rounded-panel border border-line p-3.5"
    >
      <h3 className="m-0 text-label">{t('market.reviews.yourRating')}</h3>
      <StarInput value={rating?.stars} onChange={(stars) => void rateStars(stars)} disabled={busy} label={t('market.reviews.rateGroup')} />
      <Textarea
        dir="auto"
        rows={2}
        aria-label={t('market.reviews.reviewLabel')}
        aria-invalid={tooLong || undefined}
        value={text}
        disabled={!rating}
        placeholder={rating ? undefined : t('market.reviews.chooseStars')}
        onChange={(event) => setTyped(event.target.value)}
        className="max-h-[30dvh] min-h-16 overflow-y-auto"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {length >= MARKET.reviewMax * 0.8 ? <Counter count={length} max={MARKET.reviewMax} /> : <span />}
        <div className="flex flex-wrap items-center gap-2">
          {rating ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void remove()}>
              {t('market.reviews.removeRating')}
            </Button>
          ) : null}
          <Button type="submit" variant="secondary" size="sm" disabled={!rating || !changed || tooLong || busy}>
            {t('market.reviews.saveReview')}
          </Button>
        </div>
      </div>
      {tooLong ? (
        <p role="alert" className="m-0 text-meta text-danger">
          {t('market.reviews.tooLong')}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="m-0 text-meta text-danger">
          {t(failure)}
        </p>
      ) : null}
    </form>
  )
}
