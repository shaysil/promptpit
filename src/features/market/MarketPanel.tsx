import { BookmarkIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { Post } from '@shared/domain/types.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/data'
import { useListing, useSaveListing } from '@/data/market-hooks'
import { toast } from '@/lib/toast'
import { useUiDir } from '@/lib/useUiDir'
import { cn } from '@/lib/utils'
import { PrimaryAction } from './PrimaryAction'
import { RatingSummary } from './RatingStars'

/**
 * The market panel above the body of a listed post's page (MK-spec §5): title, category, tags, the rating, saves and used
 * counts, Save, and the one primary action. The title, category and tags come with the post, so they show at once; the counts
 * and the person's own save arrive with the listing.
 */
export function MarketPanel({ post }: { post: Post }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const me = useCurrentUser()
  const listing = useListing(me ? post.id : undefined)
  const save = useSaveListing()
  const summary = post.listing
  if (!summary) return null
  const data = listing.data
  const isAuthor = me?.id === post.authorId
  const saved = data?.viewerSaved === true

  function toggleSave() {
    // The change shows at once and is taken back by the repository when refused; the person only hears that it failed.
    save(post.id, !saved).catch(() => toast.error(t('market.panel.saveFailed')))
  }

  return (
    <section aria-label={t('market.panel.label')} data-slot="market-panel" className="flex min-w-0 flex-col gap-3 rounded-panel border border-line p-3.5">
      <h2 dir={textDirection(summary.title, uiDir)} className="m-0 text-heading break-words">
        {summary.title}
      </h2>
      <div className="flex flex-wrap items-center gap-2 text-small">
        <span className="rounded-pill bg-surface px-3 py-1 text-muted">{t(`market.category.${summary.category}`)}</span>
        {summary.tags.map((tag) => (
          <Link
            key={tag}
            to={`/market?tag=${encodeURIComponent(tag)}`}
            aria-label={t('market.panel.tag', { tag })}
            className="hit-area relative rounded-pill border border-line px-3 py-1 text-muted hover:bg-surface"
          >
            <bdi dir={textDirection(tag, uiDir)}>{tag}</bdi>
          </Link>
        ))}
      </div>
      {data ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted">
          <RatingSummary count={data.ratingCount} sum={data.ratingSum} />
          <span>{t('market.panel.saves', { count: data.saveCount })}</span>
          <span>{t('market.panel.used', { count: data.usedCount })}</span>
        </div>
      ) : (
        <Skeleton className="h-5 w-48" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {/* A project's button depends on the repository's template flag, so it waits for the listing. */}
        {data || post.type !== 'link' ? <PrimaryAction post={post} isTemplate={data?.isTemplate === true} /> : <Skeleton className="h-11 w-40 rounded-pill" />}
        {me && !isAuthor ? (
          <Button type="button" variant="secondary" aria-pressed={saved} disabled={!data} onClick={toggleSave}>
            <BookmarkIcon aria-hidden className={cn(saved && 'fill-current')} />
            {t('market.panel.save')}
          </Button>
        ) : null}
      </div>
    </section>
  )
}
