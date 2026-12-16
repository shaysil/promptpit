import type { TFunction } from 'i18next'
import { ImageOffIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { SharedPostWire } from '@shared/chat-api.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { useData } from '@/data'
import { useUiDir } from '@/lib/useUiDir'

/** What a shared post says it is: "Shared a prompt", "Shared a project"; a photo post "Shared a photo". */
function kindLabel(kind: Extract<SharedPostWire, { available: true }>['kind'], t: TFunction): string {
  return kind === 'image' ? t('post.verb.photo', { count: 1 }) : t(`post.kind.${kind}`)
}

const CARD = 'flex min-w-0 items-stretch gap-3 overflow-hidden rounded-panel border border-line bg-bg text-ink'

/**
 * The post a message shares (RC-spec §4): a compact card with the author, what kind of post it is, the first line of its
 * caption or prompt and its first image, linking to `/p/:postId`. A post that was deleted since shows "This post is no
 * longer available". With `pending`, a send that has not reached the server yet holds the place of the card.
 */
export function SharedPostCard({ post, pending = false }: { post?: SharedPostWire; pending?: boolean }) {
  const { t } = useTranslation()
  const { media } = useData()
  const uiDir = useUiDir()

  if (pending || !post) {
    return (
      <div data-slot="shared-post" data-state="pending" className={`${CARD} p-3 text-meta text-muted`}>
        {t('chat.thread.sharedPending')}
      </div>
    )
  }
  if (!post.available) {
    return (
      <div data-slot="shared-post" data-state="unavailable" className={`${CARD} items-center gap-2 p-3 text-meta text-muted`}>
        <ImageOffIcon aria-hidden className="size-4 shrink-0" />
        {t('chat.thread.sharedUnavailable')}
      </div>
    )
  }
  const { author, image, firstLine } = post
  return (
    <Link
      to={`/p/${encodeURIComponent(post.id)}`}
      data-slot="shared-post"
      className={`${CARD} no-underline hover:bg-surface`}
    >
      {image ? (
        <img
          src={media.urlFor(image.mediaId, 'thumb')}
          width={image.width}
          height={image.height}
          alt={image.alt ?? ''}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="block size-20 shrink-0 self-center object-cover"
        />
      ) : null}
      <span className="flex min-w-0 flex-col justify-center gap-0.5 px-3 py-2">
        <span dir={textDirection(author.displayName, uiDir)} className="truncate text-label">
          {author.displayName}
        </span>
        <span className="text-small text-muted">{kindLabel(post.kind, t)}</span>
        {firstLine ? (
          <span dir={post.kind === 'prompt' || post.kind === 'code' ? 'ltr' : textDirection(firstLine, uiDir)} className="line-clamp-2 text-meta break-words">
            {firstLine}
          </span>
        ) : null}
      </span>
    </Link>
  )
}
