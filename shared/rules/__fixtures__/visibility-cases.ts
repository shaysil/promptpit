// The membership-period cases of `visibleIn` (shared/rules/chat.ts), as data. Two tests run THE SAME table: chat.test.ts against
// `visibleIn`, and api/_data/repos/chat.db.test.ts against the SQL predicate that mirrors it (`visibleToSql`), so the two cannot
// drift apart. Add a case here and both tests take it.
import type { Period } from '../chat.ts'

export const J1 = '2026-12-01T10:00:00.000Z'
export const L1 = '2026-12-02T10:00:00.000Z'
export const J2 = '2026-12-05T10:00:00.000Z'
export const L2 = '2026-12-06T10:00:00.000Z'
export const ONE: Period[] = [{ joinedAt: J1, leftAt: L1 }]
export const TWO: Period[] = [
  { joinedAt: J1, leftAt: L1 },
  { joinedAt: J2, leftAt: L2 },
]
export const OPEN: Period[] = [{ joinedAt: J1 }]

/** `[name, periods, message time, visible?]` */
export const VISIBILITY_CASES = [
  ['one millisecond before joinedAt', ONE, '2026-12-01T09:59:59.999Z', false],
  ['exactly at joinedAt', ONE, J1, true],
  ['inside the period', ONE, '2026-12-01T18:00:00.000Z', true],
  ['one millisecond before leftAt', ONE, '2026-12-02T09:59:59.999Z', true],
  ['exactly at leftAt', ONE, L1, false],
  ['after leftAt', ONE, '2026-12-03T00:00:00.000Z', false],
  ['rejoin: first period', TWO, '2026-12-01T12:00:00.000Z', true],
  ['rejoin: in the gap', TWO, '2026-12-03T12:00:00.000Z', false],
  ['rejoin: exactly at the second joinedAt', TWO, J2, true],
  ['rejoin: second period', TWO, '2026-12-05T12:00:00.000Z', true],
  ['rejoin: exactly at the second leftAt', TWO, L2, false],
  ['an open period shows everything from joinedAt on', OPEN, '2099-01-01T00:00:00.000Z', true],
  ['an open period hides what came before joinedAt', OPEN, '2026-12-01T09:00:00.000Z', false],
  ['no periods: nothing', [], J1, false],
  ['"added" line at joinedAt (first add)', TWO, J1, true],
  ['"left" line at leftAt', TWO, L1, false],
  ['"added" line at joinedAt (rejoin)', TWO, J2, true],
  ['"left" line at the second leftAt', TWO, L2, false],
] as const satisfies readonly (readonly [string, readonly Period[], string, boolean])[]
