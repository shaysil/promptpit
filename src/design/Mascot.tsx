import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { PIT_FIXED_COLORS as FIXED } from './mascotColors'

/**
 * Pit, the PromptPit mascot (SPEC §7.6, docs/design/SIGN-IN.md §5): the Ring P mark as a character. The stem is the
 * body, the ring is the head and the violet dot is the antenna tip. Drawn from docs/design/mascot/pit-themed.svg
 * (viewBox 0 0 360 370), shapes only.
 *
 * Colours come from tokens, so Pit follows the theme like the logo; only the white face and card, the eyes and smile,
 * the cheeks and the card lines are fixed (`mascotColors.ts`). Decorative (`aria-hidden`: on the sign-in pages the app
 * icon names the app). Never mirrored in Hebrew: forced LTR and no `rtl:` flip, like the logo. No animation.
 *
 * Every expression shares the floor shadow, body, feet, antenna and head, and differs only in its face, its arms and
 * its extras. Only `wave-card` exists so far; a new expression is one more entry in `EXPRESSIONS`.
 */

export type PitExpression = 'wave-card'

const VIEWBOX = { width: 360, height: 370 } as const

/** Under this rendered width the badges are left out (SIGN-IN.md §5): they would be a smudge. */
export const PIT_EXTRAS_MIN_SIZE = 200

interface Expression {
  /** Drawn first (behind the body): the arm that hangs behind it. */
  armsBehind: ReactNode
  face: ReactNode
  /** Drawn last (over the head): the arm in front, and what it holds. */
  armsFront: ReactNode
  /** The optional badges around Pit, drawn behind everything. */
  extras: ReactNode
}

const waveCard: Expression = {
  armsBehind: (
    <>
      <path d="M104 232 C 78 222, 62 202, 54 176" fill="none" stroke="var(--ink)" strokeWidth="13" strokeLinecap="round" />
      <circle cx="52" cy="170" r="12" fill="var(--ink)" />
    </>
  ),
  face: (
    <>
      <ellipse cx="190" cy="134" rx="9" ry="12" fill={FIXED.feature} />
      <ellipse cx="240" cy="134" rx="9" ry="12" fill={FIXED.feature} />
      <circle cx="193" cy="129" r="3.2" fill={FIXED.white} />
      <circle cx="243" cy="129" r="3.2" fill={FIXED.white} />
      <ellipse cx="170" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
      <ellipse cx="260" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
      <path d="M199 160 Q 215 175 231 160" fill="none" stroke={FIXED.feature} strokeWidth="6.5" strokeLinecap="round" />
    </>
  ),
  armsFront: (
    <>
      <g transform="rotate(-6 284 286)">
        <rect x="222" y="246" width="124" height="80" rx="12" fill={FIXED.white} stroke="var(--brand-line)" strokeWidth="3" />
        <rect x="236" y="260" width="40" height="8" rx="4" fill="var(--brand-text)" />
        <rect x="236" y="278" width="92" height="7" rx="3.5" fill={FIXED.cardLine} />
        <rect x="236" y="293" width="70" height="7" rx="3.5" fill={FIXED.cardLine} />
        <rect x="236" y="308" width="82" height="7" rx="3.5" fill={FIXED.cardLine} />
      </g>
      <path d="M168 250 C 192 252, 210 268, 226 286" fill="none" stroke="var(--ink)" strokeWidth="13" strokeLinecap="round" />
      <circle cx="228" cy="288" r="12" fill="var(--ink)" />
    </>
  ),
  extras: (
    <>
      <circle cx="46" cy="96" r="20" fill="var(--brand)" />
      <path
        transform="translate(36 86) scale(0.84)"
        fill={FIXED.white}
        d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"
      />
      <circle cx="318" cy="64" r="18" fill="var(--tint-mint)" />
      <path d="M313 55.5v17l14-8.5z" fill="var(--on-tint)" />
    </>
  ),
}

const EXPRESSIONS: Record<PitExpression, Expression> = { 'wave-card': waveCard }

interface MascotProps {
  /** Which Pit. Only `wave-card` for now. */
  expression?: PitExpression
  /** Rendered width in px; the height follows the viewBox ratio. */
  size: number
  /** The heart and play badges. Ignored under 200 px wide. */
  extras?: boolean
  className?: string
}

export function Mascot({ expression = 'wave-card', size, extras = false, className }: MascotProps) {
  const parts = EXPRESSIONS[expression]
  const height = Math.round(((size * VIEWBOX.height) / VIEWBOX.width) * 100) / 100
  return (
    <svg
      viewBox={`0 0 ${VIEWBOX.width} ${VIEWBOX.height}`}
      width={size}
      height={height}
      direction="ltr"
      aria-hidden="true"
      focusable="false"
      data-expression={expression}
      className={cn('shrink-0', className)}
    >
      <ellipse data-pit="shadow" cx="150" cy="356" rx="86" ry="9" fill="var(--brand-line)" />
      {extras && size >= PIT_EXTRAS_MIN_SIZE ? <g data-pit="extras">{parts.extras}</g> : null}
      <g data-pit="arms-behind">{parts.armsBehind}</g>
      <g data-pit="feet">
        <ellipse cx="114" cy="344" rx="22" ry="11" fill="var(--ink)" />
        <ellipse cx="160" cy="344" rx="22" ry="11" fill="var(--ink)" />
      </g>
      <rect data-pit="body" x="100" y="128" width="72" height="214" rx="36" fill="var(--ink)" />
      <g data-pit="antenna">
        <path d="M214 56 V 30" fill="none" stroke="var(--ink)" strokeWidth="7" strokeLinecap="round" />
        <circle cx="214" cy="22" r="12" fill="var(--brand-text)" />
      </g>
      <circle data-pit="head" cx="214" cy="140" r="74" fill={FIXED.white} stroke="var(--ink)" strokeWidth="22" />
      <g data-pit="face">{parts.face}</g>
      <g data-pit="arms-front">{parts.armsFront}</g>
    </svg>
  )
}
