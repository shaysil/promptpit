import { useState } from 'react'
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

const SIZE_CLASS = {
  sm: 'size-8 text-[13px]',
  md: 'size-[38px] text-[15px]',
  lg: 'size-24 text-4xl',
} as const

const SIZE_PX = { sm: 32, md: 38, lg: 96 } as const

const TONE_CLASS = {
  ink: 'bg-plate text-plate-foreground',
  brand: 'bg-brand text-primary-foreground',
} as const

interface AvatarPlateProps {
  name: string
  src?: string
  size?: 'sm' | 'md' | 'lg'
  tone?: 'ink' | 'brand'
  className?: string
  /** Use next to a visible name: the image gets `alt=""` and the initials are hidden from assistive tech. */
  decorative?: boolean
}

/** Square "car-number plate" avatar (SPEC §7.3): radius 8, initials in Archivo wdth 115 weight 800. */
export function AvatarPlate({ name, src, size = 'md', tone = 'ink', className, decorative = false }: AvatarPlateProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const showImage = src !== undefined && src !== '' && failedSrc !== src

  return (
    <span
      data-slot="avatar-plate"
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-plate font-extrabold wdth-115 select-none',
        SIZE_CLASS[size],
        TONE_CLASS[tone],
        className,
      )}
    >
      {showImage ? (
        <img
          src={src}
          alt={decorative ? '' : name}
          width={SIZE_PX[size]}
          height={SIZE_PX[size]}
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <span
          {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
          dir="auto"
        >
          {initialsOf(name)}
        </span>
      )}
    </span>
  )
}
