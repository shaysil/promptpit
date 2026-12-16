import { StoreIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ListingSummary } from '@shared/domain/types.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { useUiDir } from '@/lib/useUiDir'

/**
 * What a listed post shows in the feed (MK-spec §2): a small "In the market" chip (it opens the listing, the post page) and the
 * listing's title above the body. The author of an unlisted post sees "Not in the market" instead, which leads nowhere. Kept
 * tiny: it is part of the feed entry (SPEC §10.2), so the listing's own screens are elsewhere.
 */
export function MarketChip({ postId, listing }: { postId: string; listing: ListingSummary }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const chip = 'relative inline-flex h-8 items-center gap-1.5 rounded-pill bg-surface px-3 text-small text-muted'
  return (
    <div data-slot="market-chip" className="flex min-w-0 flex-col items-start gap-1.5">
      {listing.listed ? (
        <Link to={`/p/${encodeURIComponent(postId)}`} className={`${chip} hit-area hover:text-ink`}>
          <StoreIcon aria-hidden className="size-4" />
          {t('market.inMarket')}
        </Link>
      ) : (
        <span className={chip}>
          <StoreIcon aria-hidden className="size-4" />
          {t('market.notInMarket')}
        </span>
      )}
      <p dir={textDirection(listing.title, uiDir)} className="m-0 max-w-full text-name break-words">
        {listing.title}
      </p>
    </div>
  )
}
