import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REACTION,
  REACTIONS,
  REACTIONS_UI,
  REACTION_GLYPH,
  isReaction,
  nextAfterTap,
  reactionSummary,
  topReactions,
} from './reactions.ts'

describe('the set (UX-spec §8.1)', () => {
  it('has six reactions in the picker order', () => {
    expect(REACTIONS).toEqual(['like', 'laugh', 'wow', 'fire', 'celebrate', 'insight'])
    expect(DEFAULT_REACTION).toBe('like')
  })

  it('has a glyph for the five emoji reactions and none for like', () => {
    expect(REACTION_GLYPH).toEqual({
      laugh: '\u{1F602}',
      wow: '\u{1F62E}',
      fire: '\u{1F525}',
      celebrate: '\u{1F389}',
      insight: '\u{1F4A1}',
    })
    expect('like' in REACTION_GLYPH).toBe(false)
  })

  it('has the timings and sizes of UX-spec §8.3', () => {
    expect(REACTIONS_UI).toEqual({ holdMs: 500, hoverOpenMs: 500, hoverCloseMs: 300, moveCancelPx: 10, topMax: 3 })
  })

  it('isReaction accepts only the six ids', () => {
    for (const r of REACTIONS) expect(isReaction(r)).toBe(true)
    for (const v of ['love', '', 'Like', null, undefined, 3, {}]) expect(isReaction(v)).toBe(false)
  })

})

describe('topReactions', () => {
  it('orders by count, ties by set order', () => {
    expect(topReactions({ fire: 2, laugh: 2, like: 5 })).toEqual(['like', 'laugh', 'fire'])
  })

  it('drops zero and negative counts', () => {
    expect(topReactions({ like: 0, fire: 1, wow: 0 })).toEqual(['fire'])
    expect(topReactions({})).toEqual([])
  })

  it('respects max (default 3)', () => {
    const all = { like: 6, laugh: 5, wow: 4, fire: 3, celebrate: 2, insight: 1 }
    expect(topReactions(all)).toEqual(['like', 'laugh', 'wow'])
    expect(topReactions(all, 2)).toEqual(['like', 'laugh'])
    expect(topReactions(all, 10)).toHaveLength(6)
    expect(topReactions(all, 0)).toEqual([])
  })
})

describe('nextAfterTap (D11, D12)', () => {
  it('sets like when there is no reaction and removes any reaction', () => {
    expect(nextAfterTap(null)).toBe('like')
    for (const r of REACTIONS) expect(nextAfterTap(r)).toBeNull()
  })
})

describe('reactionSummary (D16)', () => {
  it('names the one reaction, or mixed, or null', () => {
    expect(reactionSummary(['fire', 'fire'])).toBe('fire')
    expect(reactionSummary(['fire'])).toBe('fire')
    expect(reactionSummary(['fire', 'wow'])).toBe('mixed')
    expect(reactionSummary(['like', 'fire'])).toBe('mixed')
    expect(reactionSummary([])).toBeNull()
  })
})
