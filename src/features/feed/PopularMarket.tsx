import { StarIcon, StoreIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { MarketCardWire } from '@shared/market-api.ts'
import { tintFor } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { ratingDisplay } from '@shared/rules/market.ts'
import { isolate } from '@/lib/bidi'
import { firstNameOf } from '@/lib/names'
import { TINT_BG } from '@/lib/tints'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { SideCard } from './SideCard'

function PopularItem({ card }: { card: MarketCardWire }) {
  const { t, i18n } = useTranslation()
  const uiDir = useUiDir()
  const rating = ratingDisplay(card.listing.ratingCount, card.listing.ratingSum)
  const average =
    rating.kind === 'average' ? new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating.average) : null
  return (
    <Link
      to={`/p/${encodeURIComponent(card.postId)}`}
      className="flex min-h-14 w-full items-center gap-3 rounded-panel text-start hover:bg-surface"
    >
      <span aria-hidden className={cn('flex size-10 shrink-0 items-center justify-center rounded-panel text-on-tint', TINT_BG[tintFor(card.postId)])}>
        <StoreIcon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col items-start">
        <span dir={textDirection(card.listing.title, uiDir)} className="max-w-full truncate text-label">
          {card.listing.title}
        </span>
        <span className="flex max-w-full items-center gap-2 text-small text-muted">
          <span className="truncate">{t('postCard.by', { name: isolate(firstNameOf(card.author.displayName)) })}</span>
          <span className="inline-flex shrink-0 items-center gap-1">
            <StarIcon aria-hidden className="size-3.5" />
            {average ? (
              <>
                <span aria-hidden>{average}</span>
                <span className="sr-only">{t('feed.side.popularRating', { average })}</span>
              </>
            ) : (
              <span>{rating.count > 0 ? t('feed.side.popularNewCount', { count: rating.count }) : t('feed.side.popularNew')}</span>
            )}
          </span>
        </span>
      </span>
    </Link>
  )
}

/** "Popular in the market" (MK-spec §6): up to 3 listings under Live this week; the column shows it only when there are any. */
export function PopularMarket({ cards }: { cards: MarketCardWire[] }) {
  const { t } = useTranslation()
  return (
    <SideCard title={t('feed.side.popular')} more={{ to: '/market?sort=saved', label: t('feed.side.seeMarket') }}>
      <ul className="flex flex-col gap-1">
        {cards.map((card) => (
          <li key={card.postId}>
            <PopularItem card={card} />
          </li>
        ))}
      </ul>
    </SideCard>
  )
}
