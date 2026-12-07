import { useState } from 'react'
import { tintFor } from '@shared/rules/avatar.ts'
import { TINT_BG } from '@/lib/tints'
import { cn } from '@/lib/utils'

/** First letter of the first two words, e.g. "Maya Rosen" -> "MR", "יעל כהן" -> "יכ", "Omar" -> "O". */
export function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toLocaleUpperCase() ?? '')
    .join('')
}

/** The sizes in px (SPEC §7.4): 20 stacked, 28 in a card footer or tab, 38 and 44 in rows, 76 on a profile. */
export type AvatarSize = 20 | 28 | 38 | 44 | 76

/** Box and initials role per size; the weight is always 600 (font-semibold wins over the role's own). */
const SIZE_CLASS: Record<AvatarSize, string> = {
  20: 'size-5',
  28: 'size-7 text-small',
  38: 'size-[38px] text-meta',
  44: 'size-11 text-name',
  76: 'size-[76px] text-title',
}

/** Smaller circles show no initials (§7.4). */
const MIN_INITIALS_SIZE = 28

interface AvatarProps {
  name: string
  /** Picks the tint (`tintFor`). Falls back to `name`, so pass the handle wherever there is one. */
  handle?: string
  /** The GitHub avatar URL; the initials show when it is missing or fails to load. */
  src?: string
  size?: AvatarSize
  className?: string
  /** Use next to a visible name: the image gets `alt=""` and the initials are hidden from assistive tech. */
  decorative?: boolean
}

/** Round avatar (SPEC §7.4): initials (weight 600) on the person's tint (the current user too), or the GitHub avatar. */
export function Avatar({ name, handle, src, size = 38, className, decorative = false }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const initials = initialsOf(name)
  const showImage = src !== undefined && src !== '' && failedSrc !== src

  return (
    <span
      data-slot="avatar"
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-pill font-semibold select-none',
        SIZE_CLASS[size],
        `${TINT_BG[tintFor(handle ?? name)]} text-on-tint`,
        className,
      )}
    >
      {showImage ? (
        <img
          src={src}
          alt={decorative ? '' : name}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <span
          {...(decorative || !initials ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
          dir="auto"
          className={size < MIN_INITIALS_SIZE ? 'size-full' : undefined}
        >
          {size < MIN_INITIALS_SIZE ? null : initials}
        </span>
      )}
    </span>
  )
}
