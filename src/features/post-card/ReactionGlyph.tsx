import { HeartIcon } from 'lucide-react'
import { REACTION_GLYPH, type Reaction } from '@shared/rules/reactions.ts'
import { cn } from '@/lib/utils'

/**
 * The picture of a reaction (UX-spec §8.1): `like` is the lucide heart, every other reaction is its system emoji in the
 * `font-emoji` stack. This is the only component that draws an emoji. It is decoration: the caller names the reaction.
 * `filled` fills the heart (the viewer's own like); an emoji has no outline form.
 */
export function ReactionGlyph({
  reaction,
  size,
  filled = true,
  className,
  onAnimationEnd,
}: {
  reaction: Reaction
  size: number
  filled?: boolean
  className?: string
  onAnimationEnd?: () => void
}) {
  if (reaction === 'like') {
    return <HeartIcon aria-hidden size={size} onAnimationEnd={onAnimationEnd} className={cn('shrink-0', filled && 'fill-current', className)} />
  }
  return (
    <span aria-hidden onAnimationEnd={onAnimationEnd} className={cn('inline-block shrink-0 text-center font-emoji select-none', className)} style={{ fontSize: size, lineHeight: 1, width: size, height: size }}>
      {REACTION_GLYPH[reaction]}
    </span>
  )
}
