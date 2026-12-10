import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'

/**
 * The static shapes of the two sign-in pages (docs/design/SIGN-IN.md §3, §6; mockups docs/design/sign-in.html):
 * confetti around Pit and three larger shapes behind the frosted card. Rings are outlined in `--brand-text` or
 * `--brand-line`, pills and dots take the four tints. Decorative: `aria-hidden`, no pointer events, no motion. Placed with
 * `inset-inline-start`, so they follow the page into right to left with the card and Pit.
 */
interface Piece {
  /** Inline-start and top, as a share of the layer. */
  at: [start: string, top: string]
  /** Width and height in px. */
  size: [width: number, height: number]
  /** Degrees. */
  turn?: number
  className: string
}

const pill = (tint: string) => `rounded-pill ${tint}`
const dot = pill
const ring = (outline: string) => `rounded-pill ${outline}`

/** About ten pieces around Pit from 1024 px (positions from the desktop mockup). */
const DESKTOP_CONFETTI: Piece[] = [
  { at: ['8%', '14%'], size: [46, 19], turn: -24, className: pill('bg-tint-mint') },
  { at: ['22%', '4%'], size: [26, 26], className: ring('border-6 border-brand-text') },
  { at: ['72%', '8%'], size: [52, 22], turn: 18, className: pill('bg-tint-butter') },
  { at: ['90%', '26%'], size: [14, 14], className: dot('bg-tint-sky') },
  { at: ['4%', '58%'], size: [40, 17], turn: 30, className: pill('bg-tint-sky') },
  { at: ['88%', '56%'], size: [34, 34], className: ring('border-8 border-brand-line') },
  { at: ['80%', '84%'], size: [50, 21], turn: -12, className: pill('bg-tint-mint') },
  { at: ['14%', '86%'], size: [12, 12], className: dot('bg-tint-blush') },
  { at: ['40%', '92%'], size: [22, 22], className: ring('border-5 border-brand-line') },
  { at: ['60%', '2%'], size: [30, 13], turn: -30, className: pill('bg-tint-blush') },
  { at: ['48%', '12%'], size: [10, 10], className: dot('bg-tint-mint') },
]

/**
 * Five pieces behind Pit on phones, in the top 200 px of the page. Kept below the language toggle's row at both ends,
 * so they never sit under it in either direction.
 */
const PHONE_CONFETTI: Piece[] = [
  { at: ['6%', '30%'], size: [34, 14], turn: -24, className: pill('bg-tint-mint') },
  { at: ['14%', '50%'], size: [20, 20], className: ring('border-4 border-brand-text') },
  { at: ['26%', '12%'], size: [10, 10], className: dot('bg-tint-butter') },
  { at: ['72%', '36%'], size: [36, 15], turn: 18, className: pill('bg-tint-butter') },
  { at: ['90%', '40%'], size: [9, 9], className: dot('bg-tint-mint') },
]

/** Behind the card from 1024 px, so they show through its blur: a ring, a mint pill and a butter circle. */
const CARD_BACKDROP: Piece[] = [
  { at: ['4%', '12%'], size: [150, 150], className: ring('border-34 border-brand-line') },
  { at: ['30%', '58%'], size: [130, 54], turn: -28, className: pill('bg-tint-mint') },
  { at: ['2%', '74%'], size: [90, 90], className: dot('bg-tint-butter') },
]

/**
 * One layer of shapes, absolutely placed over its positioned parent by `className`. `kind` says whether it must keep
 * clear of the form and the toggle (`confetti`) or sits behind the card on purpose (`backdrop`).
 */
function Decor({ pieces, kind, className }: { pieces: Piece[]; kind: 'confetti' | 'backdrop'; className?: string }) {
  return (
    <div data-slot="sign-in-decor" data-decor={kind} aria-hidden="true" className={cn('pointer-events-none absolute', className)}>
      {pieces.map(({ at: [start, top], size: [width, height], turn, className: look }) => {
        const style: CSSProperties = { insetInlineStart: start, top, width, height }
        if (turn) style.rotate = `${turn}deg`
        return <span key={`${start} ${top}`} className={cn('absolute', look)} style={style} />
      })}
    </div>
  )
}

export const DesktopConfetti = ({ className }: { className?: string }) => (
  <Decor pieces={DESKTOP_CONFETTI} kind="confetti" className={className} />
)
export const PhoneConfetti = ({ className }: { className?: string }) => (
  <Decor pieces={PHONE_CONFETTI} kind="confetti" className={className} />
)
export const CardBackdrop = ({ className }: { className?: string }) => (
  <Decor pieces={CARD_BACKDROP} kind="backdrop" className={className} />
)
