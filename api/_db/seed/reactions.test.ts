import { describe, expect, it } from 'vitest'
import { REACTIONS } from '../../../shared/rules/reactions.ts'
import { seedReactionAt, seedReactionFor } from './reactions.ts'

describe('seedReactionAt', () => {
  it('gives every 4th like (index 1, 5, 9, ...) a reaction other than like, the kinds going round in set order', () => {
    const run = Array.from({ length: 24 }, (_, i) => seedReactionAt(i))
    expect(run.filter((r) => r === 'like')).toHaveLength(18)
    expect(run.filter((_, i) => i % 4 === 1)).toEqual(['laugh', 'wow', 'fire', 'celebrate', 'insight', 'laugh'])
    for (const r of run) expect(REACTIONS).toContain(r)
  })
})

describe('seedReactionFor', () => {
  it('is fixed for a key and gives about a quarter of keys a non-like reaction of every kind', () => {
    expect(seedReactionFor('p-01:u-1')).toBe(seedReactionFor('p-01:u-1'))
    const all = Array.from({ length: 400 }, (_, i) => seedReactionFor(`post-${i}:user-${i * 7}`))
    const other = all.filter((r) => r !== 'like')
    expect(other.length).toBeGreaterThan(70)
    expect(other.length).toBeLessThan(130)
    expect(new Set(other).size).toBe(5)
  })
})
