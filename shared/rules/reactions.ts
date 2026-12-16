// Reactions on a post (UX-spec §8.1, §9.1; decisions D9, D10, D20). Pure: the server and the browser both read it.
// This is the one file that names the reaction glyphs, and it does so as \u{...} escapes, so it holds no emoji literal
// (src/architecture.test.ts fails on one anywhere else in src/ and shared/). The database stores ids, never glyphs.

/** The six reactions, in picker order. This is also the tie order of the top reactions. */
export const REACTIONS = ['like', 'laugh', 'wow', 'fire', 'celebrate', 'insight'] as const
export type Reaction = (typeof REACTIONS)[number]

/** What a tap on Like sets, and what a like row without a reaction means. */
export const DEFAULT_REACTION: Reaction = 'like'

/** The system emoji of the five emoji reactions. `like` has none: it is the lucide heart. */
export const REACTION_GLYPH = {
  laugh: '\u{1F602}',
  wow: '\u{1F62E}',
  fire: '\u{1F525}',
  celebrate: '\u{1F389}',
  insight: '\u{1F4A1}',
} as const satisfies Record<Exclude<Reaction, 'like'>, string>

/** Timings and sizes of the picker (UX-spec §8.3, §8.5). */
export const REACTIONS_UI = {
  /** A press this long opens the picker. */
  holdMs: 500,
  /** A hover this long opens it, on a device that hovers. */
  hoverOpenMs: 500,
  /** The picker closes this long after the pointer leaves the button and the picker. */
  hoverCloseMs: 300,
  /** A move of more than this many px cancels a hold (a scroll). */
  moveCancelPx: 10,
  /** How many reactions a post shows in its counts row. */
  topMax: 3,
} as const

export function isReaction(value: unknown): value is Reaction {
  return typeof value === 'string' && (REACTIONS as readonly string[]).includes(value)
}

/** The reactions with people, most people first, ties in set order, zero counts dropped, at most `max`. */
export function topReactions(counts: Partial<Record<Reaction, number>>, max: number = REACTIONS_UI.topMax): Reaction[] {
  return REACTIONS.map((reaction, order) => ({ reaction, order, n: counts[reaction] ?? 0 }))
    .filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n || a.order - b.order)
    .slice(0, Math.max(0, max))
    .map((r) => r.reaction)
}

/** What a tap on Like does: no reaction becomes `like`; any reaction is removed. */
export function nextAfterTap(current: Reaction | null): Reaction | null {
  return current === null ? DEFAULT_REACTION : null
}

/** The one reaction every actor of an alert group used, `'mixed'` when they differ, `null` when there are none. */
export function reactionSummary(reactions: Reaction[]): Reaction | 'mixed' | null {
  const first = reactions[0]
  if (first === undefined) return null
  return reactions.every((r) => r === first) ? first : 'mixed'
}
