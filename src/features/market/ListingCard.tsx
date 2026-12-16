import type { ReactNode } from 'react'
import { BookmarkIcon, CodeXmlIcon, LinkIcon, TerminalIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { avatarSources } from '@shared/rules/avatar.ts'
import { textDirection } from '@shared/rules/direction.ts'
import type { MarketCardWire } from '@shared/market-api.ts'
import { Avatar } from '@/components/Avatar'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useCurrentUser } from '@/data'
import { useSaveListing } from '@/data/market-hooks'
import { BLEED } from '@/features/profile/styles'
import { isolate } from '@/lib/bidi'
import { toast } from '@/lib/toast'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { RatingSummary } from './RatingStars'
import { marketHref } from './params'

/** The tinted square of each post type, as in the composer's type buttons. */
const MARKS: Record<MarketCardWire['type'], { tint: string; icon: ReactNode }> = {
  prompt: { tint: 'bg-brand-soft text-brand-text', icon: <TerminalIcon aria-hidden className="size-4" /> },
  code: { tint: 'bg-tint-butter text-on-tint', icon: <CodeXmlIcon aria-hidden className="size-4" /> },
  link: { tint: 'bg-tint-sky text-on-tint', icon: <LinkIcon aria-hidden className="size-4" /> },
}

/**
 * One listing in the market (MK-spec §5). The whole card opens the post page through the title; the tags, the author and Save
 * sit above that link. Save is neutral (the one violet button belongs to the page's empty-state action or none), and the author
 * of a listing cannot save it.
 */
export function ListingCard({ card }: { card: MarketCardWire }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const me = useCurrentUser()
  const save = useSaveListing()
  const { listing, author } = card
  const mark = MARKS[card.type]
  const saved = listing.viewerSaved
  const canSave = me !== undefined && me.id !== author.id && listing.listed

  return (
    <Card as="article" data-slot="listing-card" className={cn('relative flex min-w-0 flex-col gap-3 p-4', BLEED)}>
      <div className="flex items-center gap-2">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-panel', mark.tint)}>
          {mark.icon}
          <span className="sr-only">{t(`market.page.type.${card.type}`)}</span>
        </span>
        <span className="min-w-0 truncate rounded-pill bg-surface px-3 py-1 text-small text-muted">{t(`market.category.${listing.category}`)}</span>
        {!listing.listed ? <span className="text-small text-muted">{t('market.notInMarket')}</span> : null}
        {canSave ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-pressed={saved}
            aria-label={t('market.page.save', { title: isolate(listing.title) })}
            onClick={() => save(card.postId, !saved).catch(() => toast.error(t(saved ? 'market.page.unsaveFailed' : 'market.page.saveFailed')))}
            className="relative z-10 ms-auto"
          >
            <BookmarkIcon aria-hidden className={cn(saved && 'fill-current')} />
            {t('market.panel.save')}
          </Button>
        ) : null}
      </div>
      <Link
        to={`/p/${encodeURIComponent(card.postId)}`}
        dir={textDirection(listing.title, uiDir)}
        className="text-heading break-words after:absolute after:inset-0 after:rounded-card"
      >
        {listing.title}
      </Link>
      {listing.tags.length ? (
        <ul className="relative z-10 m-0 flex list-none flex-wrap gap-2 p-0">
          {listing.tags.map((tag) => (
            <li key={tag}>
              <Link
                to={marketHref({ tag })}
                aria-label={t('market.panel.tag', { tag })}
                className="hit-area relative block rounded-pill border border-line px-3 py-1 text-small text-muted hover:bg-surface"
              >
                <bdi dir={textDirection(tag, uiDir)}>{tag}</bdi>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {card.preview ? (
        // Prompts and code read left to right in both languages, and never wrap: the first three lines, cut at the edge.
        <pre dir="ltr" className="m-0 line-clamp-3 overflow-hidden rounded-panel bg-panel px-3 py-2 font-mono text-code whitespace-pre text-ink">
          {card.preview}
        </pre>
      ) : card.repo ? (
        <p dir="ltr" className="m-0 flex min-w-0 items-center gap-2 text-small text-muted">
          <GitHubLogo />
          <span className="sr-only">{t('market.page.repo')}</span>
          <span className="truncate font-mono text-code">
            {card.repo.owner}/{card.repo.name}
          </span>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-muted">
        <span className="relative z-10 flex min-w-0 items-center gap-2">
          <Avatar name={author.displayName} handle={author.handle} {...avatarSources(author)} size={28} decorative />
          <Link to={`/u/${encodeURIComponent(author.handle)}`} dir={textDirection(author.displayName, uiDir)} className="hit-area relative truncate text-ink">
            {author.displayName}
          </Link>
        </span>
        <RatingSummary count={listing.ratingCount} sum={listing.ratingSum} />
        <span>{t('market.panel.saves', { count: listing.saveCount })}</span>
        <span>{t('market.panel.used', { count: listing.usedCount })}</span>
      </div>
    </Card>
  )
}
