// A sliding-window limiter kept in this process's memory (PLAN MK.6, controller ruling 5: the use limit, 60 a minute per person).
// One server process runs, so memory is enough; a restart forgets the counts, which only makes the limit looser for a minute.
// Server-only. Nothing here touches the database.

export interface MemoryLimiter {
  /** Counts a hit for `key`. True when it is allowed; false when `max` hits are already in the window (a refused hit is not counted). */
  hit(key: string): boolean
  /** How many keys are held (for tests). */
  size(): number
}

/** Above this many keys, a hit first drops the keys whose hits have all aged out. */
const SWEEP_ABOVE = 1_000

export function createMemoryLimiter(opts: { max: number; windowMs: number }, now: () => number = Date.now): MemoryLimiter {
  const hits = new Map<string, number[]>()
  let sweptAt = Number.NEGATIVE_INFINITY

  function sweep(at: number): void {
    sweptAt = at
    for (const [key, times] of hits) {
      if (times.length === 0 || times[times.length - 1]! <= at - opts.windowMs) hits.delete(key)
    }
  }

  return {
    hit(key) {
      const at = now()
      if (hits.size > SWEEP_ABOVE && at - sweptAt >= opts.windowMs / 2) sweep(at)
      const times = (hits.get(key) ?? []).filter((t) => t > at - opts.windowMs)
      if (times.length >= opts.max) {
        hits.set(key, times)
        return false
      }
      times.push(at)
      hits.set(key, times)
      return true
    },
    size: () => hits.size,
  }
}
