// Which seeded and simulated likes carry a reaction other than `like` (UX-spec §9.3, PLAN UX.3). Pure and deterministic, so
// the seed stays idempotent and a second run never changes a row.
import { REACTIONS, type Reaction } from '../../../shared/rules/reactions.ts'

const OTHER = REACTIONS.filter((r): r is Reaction => r !== 'like')

/** Every 4th like (index 1, 5, 9, ...) is not a plain like; the kinds go round in set order, so a seed of 70 likes uses all five. */
export function seedReactionAt(index: number): Reaction {
  if (index % 4 !== 1) return 'like'
  return OTHER[Math.floor(index / 4) % OTHER.length]!
}

/** The same rule for a like that has no list position (a simulated one): the index is a hash of the key. About a quarter are not `like`. */
export function seedReactionFor(key: string): Reaction {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (Math.imul(h, 31) + key.charCodeAt(i)) >>> 0
  return seedReactionAt(h)
}
