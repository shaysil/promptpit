import { useState } from 'react'
import { tintFor } from '@shared/rules/avatar.ts'
import { PresenceDot } from '@/components/PresenceDot'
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

/** The sizes in px (SPEC §7.4, NETWORK): 28 in a card footer or tab, 32 beside a comment, 36 in a compact row, 38 and 44 in rows, 48 in a post header, 64 in the home profile summary, 76 in the dev gallery, 112 on a profile. */
export type AvatarSize = 28 | 32 | 36 | 38 | 44 | 48 | 64 | 76 | 112

/** Box and initials role per size; the weight is always 600 (font-semibold wins over the role's own). */
const SIZE_CLASS: Record<AvatarSize, string> = {
  28: 'size-7 text-small',
  32: 'size-8 text-small',
  36: 'size-9 text-meta',
  38: 'size-[38px] text-meta',
  44: 'size-11 text-name',
  48: 'size-12 text-name',
  64: 'size-16 text-title',
  76: 'size-[76px] text-title',
  112: 'size-28 avatar-initials-lg',
}

/** Where the dot sits: on the circle's edge at the bottom-end diagonal, which is the box corner for small avatars and further in for large ones (16 px dot from 76 px up). */
const DOT_AT: Partial<Record<AvatarSize, string>> = { 64: 'end-[3px] bottom-[3px]', 76: 'end-[3px] bottom-[3px] size-4', 112: 'end-2 bottom-2 size-4' }

interface AvatarProps {
  name: string
  /** Picks the tint (`tintFor`). Falls back to `name`, so pass the handle wherever there is one. */
  handle?: string
  /** The first image to try (the uploaded photo, else the GitHub avatar); the next source shows when it fails to load. */
  src?: string
  /** Tried when `src` is missing or fails (the GitHub avatar behind an uploaded photo); the initials show when this fails too. */
  fallbackSrc?: string
  size?: AvatarSize
  /** On the outer box (the avatar sits in a box that is always there, so the image does not remount when the dot comes), so margins and positioning work as before. */
  className?: string
  /** Use next to a visible name: the image gets `alt=""` and the initials are hidden from assistive tech. */
  decorative?: boolean
  /** A friend who is online (RC-spec §4): the green dot sits at the end-bottom corner, outside the avatar's clip. The caller decides (`useIsOnline`); nobody else gets a dot. */
  online?: boolean
  /** The dot's ring colour class when the surface behind is not `--bg`. */
  dotRing?: string
}

/** Round avatar (SPEC §7.4): initials (weight 600) on the person's tint (the current user too), or the GitHub avatar. */
export function Avatar({ name, handle, src, fallbackSrc, size = 38, className, decorative = false, online = false, dotRing }: AvatarProps) {
  // The sources that failed to load, by value: a new `src` is tried afresh.
  const [failed, setFailed] = useState<readonly string[]>([])
  const initials = initialsOf(name)
  const current = [src, fallbackSrc].find((source): source is string => !!source && !failed.includes(source))

  return (
    <span className={cn('relative inline-flex shrink-0 rounded-pill', className)}>
      <span
        data-slot="avatar"
        className={cn(
          'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-pill font-semibold select-none',
          SIZE_CLASS[size],
          `${TINT_BG[tintFor(handle ?? name)]} text-on-tint`,
        )}
      >
        {current !== undefined ? (
          <img
            key={current}
            src={current}
            alt={decorative ? '' : name}
            width={size}
            height={size}
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
            onError={() => setFailed((list) => [...list, current])}
          />
        ) : (
          <span
            {...(decorative || !initials ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
            dir="auto"
          >
            {initials}
          </span>
        )}
      </span>
      {online ? <PresenceDot ring={dotRing} className={cn('absolute', DOT_AT[size] ?? 'end-0 bottom-0')} /> : null}
    </span>
  )
}
