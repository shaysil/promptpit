import { HeartIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Reaction } from '@shared/rules/reactions.ts'
import { isolate } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import { ReactionStack } from './ReactionStack'

interface LikersLineProps {
  /** The one liker named in the line. Without it (not loaded yet) the line says how many likes there are. */
  name?: string
  /** All likes, that person's included. */
  count: number
  /** The post's top reactions (UX-spec §8.5), only when it has a non-`like` one: the stack replaces the heart and the name says "reacted". */
  reactions?: readonly Reaction[]
  /** Opens the likers list (SPEC §6.7). Without it the line is plain text. */
  onOpen?: () => void
  className?: string
}

/**
 * The counts row's likers (NETWORK §4): a 20 px `--brand` circle with a filled white heart, then "Sofia Alvarez" or
 * "Maya Rosen and 1 other"; the accessible name says that they "like this". When the post has a non-`like` reaction
 * (`reactions`, UX-spec §8.5) the circle becomes the stack of up to three reactions and the name says "reacted to this" (and
 * "N reactions" while the person is unknown). It wraps and never cuts a name; absent with no likes.
 */
export function LikersLine({ name, count, reactions, onOpen, className }: LikersLineProps) {
  const { t } = useTranslation()
  if (count < 1) return null
  const person = isolate(name ?? '')
  const others = { name: person, count: count - 1 }
  // Without a name (not loaded yet) the line only counts, and reads the same to everyone.
  const reacted = !!reactions && reactions.length > 0
  const counted = t(reacted ? 'postCard.reactions' : 'postCard.likes', { count })
  const visible = !name ? counted : count === 1 ? person : t('postCard.likers.short', others)
  const verb = reacted ? 'postCard.reactors' : 'postCard.likers'
  const spoken = !name ? visible : count === 1 ? t(`${verb}.solo`, { name: person }) : t(`${verb}.others`, others)
  const line = (
    <>
      {reacted ? (
        <ReactionStack reactions={reactions} />
      ) : (
        <span
          aria-hidden
          data-slot="likers-heart"
          className="grid size-5 shrink-0 place-items-center rounded-pill bg-brand text-brand-foreground"
        >
          <HeartIcon className="size-3 fill-current text-brand-foreground" />
        </span>
      )}
      <span aria-hidden={onOpen ? undefined : true} className="min-w-0">
        {visible}
      </span>
    </>
  )
  const style = cn('flex min-h-11 min-w-11 items-center gap-2 text-start text-meta break-words text-muted', className)
  if (!onOpen) {
    return (
      <p className={cn('m-0', style)}>
        <span className="sr-only">{spoken}</span>
        {line}
      </p>
    )
  }
  return (
    <button type="button" onClick={onOpen} aria-label={spoken} className={style}>
      {line}
    </button>
  )
}
