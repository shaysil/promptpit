import type { ReactNode } from 'react'
import { WifiOff } from 'lucide-react'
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

/** The six still expressions, `wave-card` (the default) first, and `walk`, the animated one. */
export const PIT_EXPRESSIONS = ['wave-card', 'wave', 'rest', 'offline', 'error', 'lost', 'walk'] as const
export type PitExpression = (typeof PIT_EXPRESSIONS)[number]

const VIEWBOX = { width: 360, height: 370 } as const

/** Under this rendered width the heart and play badges of `wave-card` are left out (SIGN-IN.md §5): they would be a smudge. */
export const PIT_EXTRAS_MIN_SIZE = 200

interface Expression {
  /** Drawn first (behind the body): the arm that hangs behind it. */
  armsBehind: ReactNode
  face: ReactNode
  /** Drawn last (over the head): the arm in front, and what it holds. */
  armsFront: ReactNode
  /** What is drawn around Pit, behind everything but the shadow; null for none. */
  extras: ReactNode
  /** Only the heart and play badges of `wave-card` are optional (the `extras` prop, 200 px and wider); every other extra is part of the expression. */
  extrasOptional?: boolean
}

/** An arm is a stroked path and a round hand. */
function Arm({ d, hand }: { d: string; hand: readonly [number, number] }) {
  return (
    <>
      <path d={d} fill="none" stroke="var(--ink)" strokeWidth="13" strokeLinecap="round" />
      <circle cx={hand[0]} cy={hand[1]} r="12" fill="var(--ink)" />
    </>
  )
}

/** The arm that hangs down in front of the body (rest). */
const armDownFront = <Arm d="M168 250 C 188 262, 196 282, 198 300" hand={[198, 304]} />
/** The arm out to the left, behind the body (offline, error, lost). */
const armOutBehind = <Arm d="M104 244 C 80 244, 64 232, 56 212" hand={[54, 206]} />
/** The arm out to the right, in front of the body (offline, error, lost). */
const armOutFront = <Arm d="M168 246 C 196 246, 214 254, 232 244" hand={[236, 240]} />

const smilingFace = (
  <>
    <ellipse cx="190" cy="134" rx="9" ry="12" fill={FIXED.feature} />
    <ellipse cx="240" cy="134" rx="9" ry="12" fill={FIXED.feature} />
    <circle cx="193" cy="129" r="3.2" fill={FIXED.white} />
    <circle cx="243" cy="129" r="3.2" fill={FIXED.white} />
    <ellipse cx="170" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
    <ellipse cx="260" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
    <path d="M199 160 Q 215 175 231 160" fill="none" stroke={FIXED.feature} strokeWidth="6.5" strokeLinecap="round" />
  </>
)

/** Worried: raised brows and a small round mouth (offline, error). */
const worriedFace = (
  <>
    <circle cx="190" cy="136" r="9" fill={FIXED.feature} />
    <circle cx="240" cy="136" r="9" fill={FIXED.feature} />
    <circle cx="193" cy="132" r="3" fill={FIXED.white} />
    <circle cx="243" cy="132" r="3" fill={FIXED.white} />
    <path d="M178 114 L 198 108 M232 108 L 252 114" fill="none" stroke={FIXED.feature} strokeWidth="5.5" strokeLinecap="round" />
    <ellipse cx="170" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
    <ellipse cx="260" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
    <ellipse cx="215" cy="166" rx="7" ry="9" fill={FIXED.feature} />
  </>
)

const waveCard: Expression = {
  armsBehind: <Arm d="M104 232 C 78 222, 62 202, 54 176" hand={[52, 170]} />,
  face: smilingFace,
  armsFront: (
    <>
      <g data-pit="card" transform="rotate(-6 284 286)">
        <rect x="222" y="246" width="124" height="80" rx="12" fill={FIXED.white} stroke="var(--brand-line)" strokeWidth="3" />
        <rect x="236" y="260" width="40" height="8" rx="4" fill="var(--brand-text)" />
        <rect x="236" y="278" width="92" height="7" rx="3.5" fill={FIXED.cardLine} />
        <rect x="236" y="293" width="70" height="7" rx="3.5" fill={FIXED.cardLine} />
        <rect x="236" y="308" width="82" height="7" rx="3.5" fill={FIXED.cardLine} />
      </g>
      <Arm d="M168 250 C 192 252, 210 268, 226 286" hand={[228, 288]} />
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
  extrasOptional: true,
}

/** Smiling and waving, no card (empty lists). */
const wave: Expression = {
  armsBehind: waveCard.armsBehind,
  face: smilingFace,
  armsFront: armDownFront,
  extras: null,
}

/** Eyes closed and arms down, with a "z z" (no alerts: all caught up). */
const rest: Expression = {
  armsBehind: <Arm d="M104 238 C 90 256, 84 276, 84 298" hand={[84, 304]} />,
  face: (
    <>
      <path d="M180 134 Q 190 143 200 134 M230 134 Q 240 143 250 134" fill="none" stroke={FIXED.feature} strokeWidth="6" strokeLinecap="round" />
      <ellipse cx="170" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
      <ellipse cx="260" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
      <path d="M205 162 Q 215 169 225 162" fill="none" stroke={FIXED.feature} strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  armsFront: armDownFront,
  extras: (
    <>
      <path d="M286 70 h18 l-18 20 h18" fill="none" stroke="var(--brand-text)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M314 36 h13 l-13 14 h13" fill="none" stroke="var(--brand-text)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
}

/** Worried, hands out, with a no-wifi badge (offline). The icon is lucide's WifiOff, the same seven paths as the source at 34.08 units. */
const offline: Expression = {
  armsBehind: armOutBehind,
  face: worriedFace,
  armsFront: armOutFront,
  extras: (
    <>
      <circle cx="314" cy="66" r="26" fill="var(--tint-blush)" />
      <WifiOff x={297} y={49} width={34.08} height={34.08} color="var(--on-tint)" strokeWidth={2} aria-hidden="true" />
    </>
  ),
}

/** Worried, hands out (a screen that failed to load). */
const error: Expression = { armsBehind: armOutBehind, face: worriedFace, armsFront: armOutFront, extras: null }

/** Eyes to one side, a wavy mouth, hands out, with a "?" (not found). */
const lost: Expression = {
  armsBehind: armOutBehind,
  face: (
    <>
      <ellipse cx="184" cy="134" rx="9" ry="12" fill={FIXED.feature} />
      <ellipse cx="234" cy="134" rx="9" ry="12" fill={FIXED.feature} />
      <circle cx="181" cy="129" r="3.2" fill={FIXED.white} />
      <circle cx="231" cy="129" r="3.2" fill={FIXED.white} />
      <ellipse cx="170" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
      <ellipse cx="260" cy="160" rx="12" ry="7" fill={FIXED.cheek} />
      <path d="M201 164 q 7 -6 14 0 t 14 0" fill="none" stroke={FIXED.feature} strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  armsFront: armOutFront,
  extras: (
    <>
      <path d="M296 52 a14 14 0 1 1 16 14 c-4 1-6 4-6 8 v4" fill="none" stroke="var(--brand-text)" strokeWidth="7" strokeLinecap="round" />
      <circle cx="306" cy="94" r="5" fill="var(--brand-text)" />
    </>
  ),
}

const EXPRESSIONS: Record<Exclude<PitExpression, 'walk'>, Expression> = { 'wave-card': waveCard, wave, rest, offline, error, lost }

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
  className?: string
}

export function Mascot({ expression = 'wave-card', size, extras = false, className }: MascotProps) {
  const height = Math.round(((size * VIEWBOX.height) / VIEWBOX.width) * 100) / 100
  if (expression === 'walk') return <WalkingPit size={size} height={height} className={className} />
  const parts = EXPRESSIONS[expression]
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
      {parts.extras !== null && (!parts.extrasOptional || (extras && size >= PIT_EXTRAS_MIN_SIZE)) ? (
        <g data-pit="extras">{parts.extras}</g>
      ) : null}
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
