import { StarIcon } from 'lucide-react'
import { useRef, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { Stars } from '@shared/domain/types.ts'
import { ratingDisplay } from '@shared/rules/market.ts'
import { cn } from '@/lib/utils'

const FIVE = [1, 2, 3, 4, 5] as const

/** Five stars, `value` of them filled. Read only: the name says how many (`market.rating.stars`). */
export function RatingStars({ value, className }: { value: number; className?: string }) {
  const { t } = useTranslation()
  return (
    // A row of pictures that never mirrors: the first star is the lowest rating in both directions.
    <span role="img" aria-label={t('market.rating.stars', { count: value })} dir="ltr" className={cn('inline-flex items-center gap-0.5 text-brand-text', className)}>
      {FIVE.map((n) => (
        <StarIcon key={n} aria-hidden className={cn('size-4', n <= value && 'fill-current')} />
      ))}
    </span>
  )
}

/**
 * The average, or "New" before 3 ratings, with the count: "4.6" and "12 ratings", "New" and "2 ratings" (MK ruling 3: no "·"
 * between them). No count at all shows only "New".
 */
export function RatingSummary({ count, sum, className }: { count: number; sum: number; className?: string }) {
  const { t, i18n } = useTranslation()
  const rating = ratingDisplay(count, sum)
  const average = rating.kind === 'average' ? new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating.average) : null
  return (
    <span data-slot="rating-summary" className={cn('inline-flex items-center gap-1.5', className)}>
      <StarIcon aria-hidden className="size-4 text-brand-text" />
      {average ? (
        <>
          <span aria-hidden className="font-semibold text-ink">
            {average}
          </span>
          <span className="sr-only">{t('market.rating.average', { average })}</span>
        </>
      ) : (
        <span className="font-semibold text-ink">{t('market.rating.new')}</span>
      )}
      {count > 0 ? <span className="text-muted">{t('market.rating.count', { count })}</span> : null}
    </span>
  )
}

/**
 * The five stars the person picks (1 to 5): a radio group. The group stays left to right in Hebrew too (a scale like numerals,
 * never mirrored), so the arrows follow what the eye sees: Right and Up add a star, Left and Down take one away, Home and End
 * go to the ends. The arrows only move the focus (a choice saves the rating at once, so each key press must not); Space,
 * Enter or a tap picks. One star is in the tab order: the chosen one, or the first.
 */
export function StarInput({ value, onChange, disabled, label }: { value: Stars | undefined; onChange(stars: Stars): void; disabled?: boolean; label: string }) {
  const { t } = useTranslation()
  const group = useRef<HTMLDivElement>(null)
  const focusStar = (n: number) => group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[n - 1]?.focus()
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, n: number) => {
    const next = { ArrowRight: n + 1, ArrowUp: n + 1, ArrowLeft: n - 1, ArrowDown: n - 1, Home: 1, End: 5 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    focusStar(Math.min(5, Math.max(1, next)))
  }
  return (
    <div ref={group} role="radiogroup" aria-label={label} dir="ltr" className="flex items-center gap-0.5">
      {FIVE.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          tabIndex={n === (value ?? 1) ? 0 : -1}
          aria-label={t('market.reviews.star', { count: n })}
          disabled={disabled}
          onClick={() => onChange(n)}
          onKeyDown={(event) => onKeyDown(event, n)}
          className="hit-area relative flex size-9 items-center justify-center rounded-pill text-brand-text hover:bg-brand-soft disabled:opacity-50"
        >
          <StarIcon aria-hidden className={cn('size-6', value !== undefined && n <= value && 'fill-current')} />
        </button>
      ))}
    </div>
  )
}
