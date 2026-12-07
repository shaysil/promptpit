// The avatar tint (SPEC §7.1, shared/rules/avatar.ts) must use all four colours across the seeded people.
import { describe, expect, it } from 'vitest'
import { tintFor } from '../../../shared/rules/avatar.ts'
import { SEED_USERS } from './users.ts'

describe('tintFor over the seed handles', () => {
  it('reaches all four tints across the 16 seed handles, with no tint taking more than half of them', () => {
    const counts = new Map<string, number>()
    for (const u of SEED_USERS) counts.set(tintFor(u.handle), (counts.get(tintFor(u.handle)) ?? 0) + 1)
    expect(SEED_USERS).toHaveLength(16)
    expect([...counts.keys()].sort()).toEqual(['blush', 'butter', 'mint', 'sky'])
    for (const n of counts.values()) expect(n).toBeLessThanOrEqual(8)
  })
})
