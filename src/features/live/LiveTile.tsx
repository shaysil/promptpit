import { PlayIcon } from 'lucide-react'
import { tintFor, type Tint } from '@shared/rules/avatar.ts'
import { Avatar } from '@/components/Avatar'
import { TINT_BG } from '@/lib/tints'
import { cn } from '@/lib/utils'

interface LiveTileProps {
  /** The repo name, shown LTR and ellipsised. */
  repo: string
  /** The author's display name; the tile shows a mini avatar and the first name. */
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

/**
 * One tile of a Live row (SPEC §6.3, §6.9, §7.4): 136 x 68 px, 18 px radius, on the repo's tint; the repo name (LTR),
 * then a 20 px mini avatar, the author's first name and a play glyph. Text on a tint is always ink. The play glyph is a
 * media control, so it never mirrors. Rows of tiles scroll sideways (the row is `LiveRow`, M3.5).
 */
export function LiveTile({ repo, authorName, tint, href, onOpen, className }: LiveTileProps) {
  const classes = cn(
    'flex h-[68px] w-[136px] shrink-0 flex-col justify-between rounded-tile py-[9px] ps-3 pe-2.5 text-start text-on-tint no-underline',
    TINT_BG[tint ?? tintFor(repo)],
    className,
  )
  const content = (
    <>
      <span dir="ltr" className="block w-full truncate text-small leading-tight font-semibold">
        {repo}
      </span>
      <span className="flex w-full items-center gap-1.5 text-meta">
        <Avatar name={authorName} variant="onTint" size={20} decorative />
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {firstNameOf(authorName)}
        </span>
        <PlayIcon aria-hidden className="size-4 shrink-0 fill-current" />
      </span>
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
