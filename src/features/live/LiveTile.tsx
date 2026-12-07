import { tintFor, type Tint } from '@shared/rules/avatar.ts'
import { TINT_BG } from '@/lib/tints'
import { cn } from '@/lib/utils'

interface LiveTileProps {
  /** The repo name, shown LTR and ellipsised under the circle. */
  repo: string
  /** The author's display name. Not drawn; it is part of the accessible name, so a screen reader hears who built it. */
  authorName: string
  /** The repo's tint; defaults to `tintFor(repo)`. */
  tint?: Tint
  /** Renders a link (the live-app viewer route). Without it the tile is a button that calls `onOpen`. */
  href?: string
  onOpen?: () => void
  className?: string
}

/** "Maya Rosen" -> "Maya". */
export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? ''
}

/** Up to two letters for the circle: the first letters of the first two words of the repo name ("habit-heatmap" -> "HH", "next.js" -> "NJ"), or the first two letters of a single word. */
export function repoInitials(repo: string): string {
  const words = repo.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const letters = words.length > 1 ? words.slice(0, 2).map((w) => Array.from(w)[0] ?? '') : Array.from(words[0] ?? '').slice(0, 2)
  return letters.join('').toLocaleUpperCase()
}

/**
 * One story circle of a Live row (SPEC §6.3, §6.9, §7.4): a 64 px circle on the repo's tint with the repo's initials
 * and a 2 px `--brand` ring (2 px gap), the repo name (12.5 px, one line, LTR) under it. Text on a tint is always ink.
 * The tile is 72 px wide; rows of tiles scroll sideways (the row is `LiveRow`, M3.5).
 */
export function LiveTile({ repo, authorName, tint, href, onOpen, className }: LiveTileProps) {
  const classes = cn('flex w-[72px] shrink-0 flex-col items-center gap-1.5 text-ink no-underline', className)
  const content = (
    <>
      <span
        aria-hidden
        data-slot="live-circle"
        className={cn(
          'grid size-16 place-items-center rounded-pill font-bold text-on-tint ring-2 ring-brand-mark ring-offset-2 ring-offset-bg',
          TINT_BG[tint ?? tintFor(repo)],
        )}
      >
        <span dir="ltr">{repoInitials(repo)}</span>
      </span>
      <span dir="ltr" className="block w-full truncate text-center text-meta font-medium">
        {repo}
      </span>
      {firstNameOf(authorName) ? <span className="sr-only">, {firstNameOf(authorName)}</span> : null}
    </>
  )
  return href ? (
    <a data-slot="live-tile" href={href} className={classes}>
      {content}
    </a>
  ) : (
    <button data-slot="live-tile" type="button" onClick={onOpen} className={classes}>
      {content}
    </button>
  )
}
