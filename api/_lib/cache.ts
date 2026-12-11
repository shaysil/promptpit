// A small in-memory LRU with a time to live, for the proxy routes (SPEC §8.5): one per route, per server process, so
// repeated card views do not spend GitHub quota or refetch a site. Server-only; nothing is shared between processes.

export interface Lru<V> {
  get(key: string): V | undefined
  set(key: string, value: V): void
}

/** A cap on the total size of the values, measured by `sizeOf` (bytes, or a close estimate such as a string length). */
export interface ByteBudget<V> {
  maxBytes: number
  sizeOf: (value: V) => number
}

/**
 * Holds at most `max` entries, each for `ttlMs` from when it was set. A read makes an entry the newest; it does not
 * renew its time. With a `budget`, the least recently used entries also go until the sizes fit, and a value larger than
 * the whole budget is never stored.
 */
export function createLru<V>(max: number, ttlMs: number, budget?: ByteBudget<V>): Lru<V> {
  if (!Number.isInteger(max) || max < 1) throw new RangeError('max must be an integer of at least 1')
  if (!(ttlMs > 0)) throw new RangeError('ttlMs must be positive')
  if (budget && !(budget.maxBytes > 0)) throw new RangeError('maxBytes must be positive')
  // A Map iterates in insertion order, so the first key is always the least recently used.
  const entries = new Map<string, { value: V; expiresAt: number; size: number }>()
  let total = 0
  const remove = (key: string) => {
    const entry = entries.get(key)
    if (!entry) return
    entries.delete(key)
    total -= entry.size
  }
  return {
    get(key) {
      const entry = entries.get(key)
      if (!entry) return undefined
      if (Date.now() >= entry.expiresAt) {
        remove(key)
        return undefined
      }
      entries.delete(key)
      entries.set(key, entry)
      return entry.value
    },
    set(key, value) {
      remove(key)
      const size = budget ? budget.sizeOf(value) : 0
      if (budget && size > budget.maxBytes) return
      entries.set(key, { value, expiresAt: Date.now() + ttlMs, size })
      total += size
      while (entries.size > max || (budget && total > budget.maxBytes)) {
        const oldest = entries.keys().next()
        if (oldest.done) break
        remove(oldest.value)
      }
    },
  }
}

/**
 * An LRU (`max`, `ttlMs`, optional byte `budget`) in front of `load`: a hit answers from memory, and parallel misses of
 * one key share a single load (two misses never both call upstream). A failed load is not kept; a value over the budget
 * is answered but not kept.
 */
export function createCachedLoader<V>(
  max: number,
  ttlMs: number,
  budget?: ByteBudget<V>,
): (key: string, load: () => Promise<V>) => Promise<V> {
  const cache = createLru<V>(max, ttlMs, budget)
  const inFlight = new Map<string, Promise<V>>()
  return (key, load) => {
    const cached = cache.get(key)
    if (cached !== undefined) return Promise.resolve(cached)
    let pending = inFlight.get(key)
    if (!pending) {
      pending = load()
        .then((value) => {
          cache.set(key, value)
          return value
        })
        .finally(() => inFlight.delete(key))
      inFlight.set(key, pending)
    }
    return pending
  }
}
