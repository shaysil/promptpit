import type { CSSProperties } from 'react'
import { REACTIONS_UI, type Reaction } from '@shared/rules/reactions.ts'
import { cn } from '@/lib/utils'
import { ReactionGlyph } from './ReactionGlyph'

/**
 * One reaction as a 20 px circle with a 2 px ring in the card colour (UX-spec §8.5, §8.6): `like` is the violet circle with
 * the white heart, any other reaction a `--bg` circle with its glyph at 12 px. Decoration: the caller names the reaction.
 */
export function ReactionCircle({ reaction, className, style }: { reaction: Reaction; className?: string; style?: CSSProperties }) {
  return (
    <span
      aria-hidden
      data-reaction={reaction}
      style={style}
      className={cn(
        'relative grid size-5 shrink-0 place-items-center rounded-pill ring-2 ring-bg',
        reaction === 'like' ? 'bg-brand text-brand-foreground' : 'bg-bg',
        className,
      )}
    >
      <ReactionGlyph reaction={reaction} size={12} />
    </span>
  )
}

/**
 * The counts row's circles (UX-spec §8.5): up to three in the order given, each overlapping the one before by 6 px toward
 * the inline-end, the first on top. Hidden from screen readers; the line next to it says what people did.
 */
export function ReactionStack({ reactions }: { reactions: readonly Reaction[] }) {
  const shown = reactions.slice(0, REACTIONS_UI.topMax)
  return (
    <span aria-hidden data-slot="reaction-stack" className="flex shrink-0 items-center">
      {shown.map((reaction, i) => (
        <ReactionCircle key={reaction} reaction={reaction} style={{ zIndex: shown.length - i }} className={cn(i > 0 && '-ms-1.5')} />
      ))}
    </span>
  )
}
