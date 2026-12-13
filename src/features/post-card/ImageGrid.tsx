// The images of a post (IM-spec §1): a grid at the full width of the card, a 12 px radius and 2 px gaps. One image keeps
// its ratio (4:5 at the tallest, 16:9 at the widest), two sit side by side, three are one large and two stacked, four make
// a 2 x 2 grid. The cells are laid out by CSS grid, so the first image is at the inline-start in Hebrew too, and an image
// itself is never mirrored. Every `<img>` has its stored size, `decoding="async"` and, but for the first card, lazy loading.
import { useId, useState, type CSSProperties } from 'react'
import { PauseIcon, PlayIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PostImageView, User } from '@shared/domain/types.ts'
import { altFallback, gridLayout, singleAspect, type GridLayout } from '@shared/rules/media.ts'
import { textDirection } from '@shared/rules/direction.ts'
import { useData } from '@/data'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/lib/useReducedMotion'
import { useUiDir } from '@/lib/useUiDir'

interface ImageGridProps {
  images: PostImageView[]
  /** Whose images these are: the fallback description names them. */
  author: Pick<User, 'displayName'>
  /** The first card of a page: its images load at once instead of lazily. */
  eager?: boolean
  /** Prompt and link posts show their images under a "Screenshots" label. */
  label?: 'screenshots'
  /** Opens the image viewer at this image; without it the images are plain pictures. */
  onOpen?: (index: number) => void
  className?: string
}

const GRID: Record<GridLayout, string> = {
  single: 'grid-cols-1',
  pair: 'grid-cols-2',
  'one-two': 'grid-cols-2 grid-rows-2 aspect-[4/3]',
  quad: 'grid-cols-2 grid-rows-2 aspect-square',
}

export function ImageGrid({ images, author, eager = false, label, onOpen, className }: ImageGridProps) {
  const { t } = useTranslation()
  const labelId = useId()
  const shown = images.slice(0, 4)
  if (shown.length === 0) return null
  const layout = gridLayout(shown.length)
  const first = shown[0]!
  const style: CSSProperties | undefined =
    layout === 'single' ? { aspectRatio: String(singleAspect(first.width, first.height)) } : undefined

  const describe = (position: number) => {
    const v = altFallback(position, shown.length, author.displayName)
    return t(v.key, { index: v.index, total: v.total, name: v.name })
  }

  const grid = (
    <div
      data-slot="image-grid"
      data-layout={layout}
      style={style}
      className={cn('grid gap-0.5 overflow-hidden rounded-panel', GRID[layout], className)}
    >
      {shown.map((image, index) => (
        <ImageCell
          key={image.mediaId}
          image={image}
          alt={image.alt ?? describe(index + 1)}
          position={{ index: index + 1, total: shown.length }}
          single={layout === 'single'}
          className={cn(layout === 'one-two' && index === 0 && 'row-span-2', layout === 'pair' && 'aspect-square')}
          eager={eager}
          onOpen={onOpen ? () => onOpen(index) : undefined}
        />
      ))}
    </div>
  )
  if (!label) return grid
  return (
    <div role="group" aria-labelledby={labelId} className="flex min-w-0 flex-col gap-1.5">
      <p id={labelId} className="m-0 text-small text-muted">
        {t('media.screenshots')}
      </p>
      {grid}
    </div>
  )
}

function ImageCell({
  image,
  alt,
  position,
  single,
  className,
  eager,
  onOpen,
}: {
  image: PostImageView
  alt: string
  position: { index: number; total: number }
  single: boolean
  className?: string
  eager: boolean
  onOpen?: () => void
}) {
  const { t } = useTranslation()
  const { media } = useData()
  const uiDir = useUiDir()
  const reduced = useReducedMotion()
  const [playing, setPlaying] = useState(false)
  const gif = image.mime === 'image/gif'
  // The grid shows the thumbnail; an animated GIF shows its original, which moves, unless the person asked for less
  // motion: then it shows its still thumbnail and a play button, and plays only while it is pressed on. Without a ready
  // thumbnail `?v=thumb` would redirect to the animation, so a placeholder stands in and no image is requested.
  const toggle = gif && reduced
  const still = toggle && !playing
  const placeholder = still && !image.thumbReady
  const src = gif && !still ? media.urlFor(image.mediaId) : media.urlFor(image.mediaId, 'thumb')
  const description = image.alt ? textDirection(image.alt, uiDir) : undefined
  const picture = placeholder ? (
    <div
      role="img"
      aria-label={alt}
      dir={description}
      className="flex size-full items-center justify-center overflow-hidden bg-surface p-3 text-center text-meta text-muted"
    >
      {image.alt ? <span aria-hidden>{image.alt}</span> : null}
    </div>
  ) : (
    <img
      src={src}
      width={image.width}
      height={image.height}
      alt={alt}
      // The description is the author's own text: its direction comes from its letters.
      dir={description}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      className={cn('block size-full', single ? 'object-contain' : 'object-cover')}
    />
  )
  const label = (kind: 'play' | 'pause') =>
    position.total > 1 ? t(`media.gif.${kind}Of`, position) : t(`media.gif.${kind}`)
  return (
    <div data-slot="image-cell" className={cn('relative min-h-0 min-w-0 overflow-hidden bg-surface', className)}>
      {onOpen ? (
        <button type="button" onClick={onOpen} className="block size-full cursor-zoom-in focus-visible:-outline-offset-2">
          {picture}
        </button>
      ) : (
        picture
      )}
      {toggle ? (
        <button
          type="button"
          onClick={() => setPlaying(still)}
          className="absolute start-1/2 top-1/2 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-pill border border-line-strong bg-bg text-ink rtl:translate-x-1/2"
        >
          {still ? <PlayIcon aria-hidden className="size-5" /> : <PauseIcon aria-hidden className="size-5" />}
          <span className="sr-only">{label(still ? 'play' : 'pause')}</span>
        </button>
      ) : null}
    </div>
  )
}
