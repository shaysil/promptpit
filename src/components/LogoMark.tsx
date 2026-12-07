import { cn } from '@/lib/utils'

/**
 * The Ring P mark (SPEC §6.13; geometry and rules in docs/design/icons/README.md): a rounded stem and a ring that read
 * as a P, with a dot in the ring. The P takes the surrounding text colour and the dot the violet accent, so it follows
 * light and dark themes without hex values. Decorative: the wordmark beside it carries the name. Never mirrored in
 * Hebrew, so it is forced LTR and has no `rtl:` flip.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 96 96"
      direction="ltr"
      aria-hidden="true"
      focusable="false"
      className={cn('size-7 shrink-0', className)}
    >
      <g transform="translate(-1 -1)">
        <path fill="currentColor" d="M25 12A9 9 0 0 1 34 21V77A9 9 0 0 1 16 77V21A9 9 0 0 1 25 12Z" />
        <circle cx="56" cy="38" r="18" fill="none" stroke="currentColor" strokeWidth="16" />
        <circle cx="56" cy="38" r="5.5" className="fill-brand-text" />
      </g>
    </svg>
  )
}
