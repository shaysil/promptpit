import { lazy, Suspense, useEffect } from 'react'
import { once, prefetch, whenIdle } from '@/lib/deferred'
import { cn } from '@/lib/utils'
import { PIT_FIXED_COLORS as FIXED } from './mascotColors'
import './mascot-walk.css'

/**
 * Pit, the PromptPit mascot (SPEC §7.6, docs/design/SIGN-IN.md §5, docs/design/MASCOT.md): the Ring P mark as a
 * character. The stem is the body, the ring is the head and the violet dot is the antenna tip. Drawn from
 * docs/design/mascot/pit-themed.svg and pit-<expression>-themed.svg (viewBox 0 0 360 370), shapes only.
 *
 * Colours come from tokens, so Pit follows the theme like the logo; only Pit's own white shapes (the face, the card and
 * the heart glyph), the eyes and mouth, the cheeks and the card lines are fixed (`mascotColors.ts`). Decorative
 * (`aria-hidden`: the text beside Pit carries the message). Never mirrored in Hebrew: nothing here applies a transform to
 * the whole drawing or an `rtl:` flip, like the logo (the `direction` attribute only fixes the direction of text, it does
 * not stop mirroring). The still expressions have no animation; `walk` is the one animated Pit (see below).
 *
 * Every expression shares the floor shadow, body, feet, antenna and head, and differs only in its face, its arms and its
 * extra. A new expression is one more entry in `EXPRESSIONS` (and in `PIT_EXPRESSIONS`).
 *
 * `walk` (MASCOT.md §5) is the exception: it walks in place on the app-start loading screen only, in plain CSS transforms
 * (`mascot-walk.css`, from pit-walk-themed.svg), and stands still under `prefers-reduced-motion`. Its drawing is a little
 * different (feet, arms and shadow sit elsewhere), so it has its own component with the same `data-pit` group names, and
 * `extras` does not apply.
 */

/** The seven still expressions, `wave-card` (the default) first, and `walk`, the animated one. `thinking` is for the chat bubble (UX-spec §7). */
export const PIT_EXPRESSIONS = ['wave-card', 'wave', 'rest', 'offline', 'error', 'lost', 'thinking', 'walk'] as const
export type PitExpression = (typeof PIT_EXPRESSIONS)[number]

export const VIEWBOX = { width: 360, height: 370 } as const

/** Under this rendered width the heart and play badges of `wave-card` are left out (SIGN-IN.md §5): they would be a smudge. */
export const PIT_EXTRAS_MIN_SIZE = 200

/** An arm is a stroked path and a round hand. */
export function Arm({ d, hand }: { d: string; hand: readonly [number, number] }) {
  return (
    <>
      <path d={d} fill="none" stroke="var(--ink)" strokeWidth="13" strokeLinecap="round" />
      <circle cx={hand[0]} cy={hand[1]} r="12" fill="var(--ink)" />
    </>
  )
}

/** The `viewBox` of a Pit: the whole drawing, or the square head crop (UX-spec §7: the head ring, the antenna, the hand on the chin and the thought cloud). */
export const pitViewBox = (crop?: 'head') => (crop ? '112 -28 272 272' : `0 0 ${VIEWBOX.width} ${VIEWBOX.height}`)

/** The rendered height of a Pit `size` px wide; with the head crop the box is a square. */
export const pitHeight = (size: number, crop?: 'head') =>
  crop ? size : Math.round(((size * VIEWBOX.height) / VIEWBOX.width) * 100) / 100

/** Dashes of the ground: 24 by 4, every 48 units from -48 to 432, so one step pair (48 units) loops without a seam. */
const GROUND_DASHES = Array.from({ length: 11 }, (_, i) => -48 + 48 * i)

/** Pit walking in place (the loading screen). Everything that moves has a `pit-walk-*` class; see mascot-walk.css. */
function WalkingPit({ size, height, className }: { size: number; height: number; className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${VIEWBOX.width} ${VIEWBOX.height}`}
      width={size}
      height={height}
      direction="ltr"
      aria-hidden="true"
      focusable="false"
      data-expression="walk"
      className={cn('pit-walk shrink-0', className)}
    >
      <g data-pit="ground" className="pit-walk-ground">
        {GROUND_DASHES.map((x) => (
          <rect key={x} x={x} y="358" width="24" height="4" rx="2" fill="var(--brand-line)" />
        ))}
      </g>
      <ellipse data-pit="shadow" cx="138" cy="352" rx="70" ry="7" fill="var(--brand-line)" />
      <g data-pit="feet">
        <ellipse className="pit-walk-foot pit-walk-foot-later" cx="116" cy="344" rx="22" ry="11" fill="var(--ink)" />
        <ellipse className="pit-walk-foot" cx="160" cy="344" rx="22" ry="11" fill="var(--ink)" />
      </g>
      <g className="pit-walk-tilt">
        <g className="pit-walk-bob">
          <g data-pit="arms">
            <g className="pit-walk-arm-l">
              <Arm d="M104 236 C 90 254, 82 274, 78 292" hand={[76, 298]} />
            </g>
            <g className="pit-walk-arm-r">
              <Arm d="M168 246 C 182 262, 190 280, 194 296" hand={[196, 302]} />
            </g>
          </g>
          <rect data-pit="body" x="100" y="128" width="72" height="214" rx="36" fill="var(--ink)" />
          <g data-pit="antenna" className="pit-walk-ant">
            <path d="M214 56 V 30" fill="none" stroke="var(--ink)" strokeWidth="7" strokeLinecap="round" />
            <circle cx="214" cy="22" r="12" fill="var(--brand-text)" />
          </g>
          <circle data-pit="head" cx="214" cy="140" r="74" fill={FIXED.white} stroke="var(--ink)" strokeWidth="22" />
          <g data-pit="face">
            <ellipse className="pit-walk-eye" cx="196" cy="134" rx="9" ry="12" fill={FIXED.feature} />
            <ellipse className="pit-walk-eye" cx="246" cy="134" rx="9" ry="12" fill={FIXED.feature} />
            <circle cx="199" cy="129" r="3.2" fill={FIXED.white} />
            <circle cx="249" cy="129" r="3.2" fill={FIXED.white} />
            <ellipse cx="174" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
            <ellipse cx="262" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
            <path d="M205 160 Q 221 175 237 160" fill="none" stroke={FIXED.feature} strokeWidth="6.5" strokeLinecap="round" />
          </g>
        </g>
      </g>
    </svg>
  )
}

interface MascotProps {
  /** Which Pit (MASCOT.md §2). */
  expression?: PitExpression
  /** Rendered width in px; the height follows the viewBox ratio. */
  size: number
  /** The heart and play badges of `wave-card`. Ignored under 200 px wide and for every other expression. */
  extras?: boolean
  /** `head`: a square crop of the head, the hand and the thought cloud (the chat bubble, UX-spec §7). Still expressions only; `walk` ignores it. */
  crop?: 'head'
  className?: string
}

export type { MascotProps }

// The still expressions (MascotStill.tsx) load when one is first drawn, not with the feed (SPEC §10.2): the walking Pit of
// the loading screen is the only one the first paint needs. Pit is decorative, so until the drawing has arrived, and if it
// never does (offline, an old file name after a deploy), an empty box of the same size holds its place. The chunk is also
// fetched when the browser is idle after the first content, so the first drawing rarely waits for it.
const loadStill = once(() => import('./MascotStill'))

/** The empty box that holds the place of a Pit (aria-hidden: Pit is decoration). */
function PitBox({ expression, size, crop, className }: Pick<MascotProps, 'expression' | 'size' | 'crop' | 'className'>) {
  return (
    <svg
      viewBox={pitViewBox(crop)}
      width={size}
      height={pitHeight(size, crop)}
      aria-hidden="true"
      focusable="false"
      data-expression={expression}
      className={cn('shrink-0', className)}
    />
  )
}

const MascotStill = lazy(() => loadStill().catch(() => ({ default: PitBox })))

export function Mascot({ expression = 'wave-card', size, extras = false, crop, className }: MascotProps) {
  useEffect(() => whenIdle(() => prefetch(loadStill)), [])
  if (expression === 'walk') return <WalkingPit size={size} height={pitHeight(size)} className={className} />
  return (
    <Suspense fallback={<PitBox expression={expression} size={size} crop={crop} className={className} />}>
      <MascotStill expression={expression} size={size} extras={extras} crop={crop} className={className} />
    </Suspense>
  )
}
