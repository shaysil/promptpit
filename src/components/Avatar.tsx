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

/** The sizes in px (SPEC §7.4): 20 in tiles, 38 and 44 in rows, 76 on a profile. */
export type AvatarSize = 20 | 38 | 44 | 76

const SIZE_CLASS: Record<AvatarSize, string> = {
  20: 'size-5 text-[10.5px]',
  38: 'size-[38px] text-[13.5px]',
  44: 'size-11 text-[15px]',
  76: 'size-[76px] text-[26px] tracking-[-0.02em]',
}

interface AvatarProps {
  name: string
  /** Picks the tint (`tintFor`). Falls back to `name`, so pass the handle wherever there is one. */
  handle?: string
  /** The GitHub avatar URL; the initials show when it is missing or fails to load. */
  src?: string
  size?: AvatarSize
  /** `tint` (default): initials on the person's tint. `brand`: a violet (`--brand`) circle with white initials, the current user (top bar, nav, composer card). `onTint`: the fixed dark ink (`--on-tint`) with white initials, for a mini avatar on a tint (Live tiles), which must not flip in dark. */
  variant?: 'tint' | 'brand' | 'onTint'
  className?: string
  /** Use next to a visible name: the image gets `alt=""` and the initials are hidden from assistive tech. */
  decorative?: boolean
}

/** Round avatar (SPEC §7.4): initials (weight 600) on the person's tint, or the GitHub avatar. */
export function Avatar({ name, handle, src, size = 38, variant = 'tint', className, decorative = false }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const initials = initialsOf(name)
  const showImage = src !== undefined && src !== '' && failedSrc !== src

  return (
    <span
      data-slot="avatar"
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-pill font-semibold select-none',
        SIZE_CLASS[size],
        variant === 'brand'
          ? 'bg-brand text-brand-foreground'
          : variant === 'onTint'
            ? 'bg-on-tint text-brand-foreground'
            : `${TINT_BG[tintFor(handle ?? name)]} text-on-tint`,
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
        <span {...(decorative || !initials ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })} dir="auto">
          {initials}
        </span>
      )}
    </span>
  )
}
