// A small in-memory LRU with a time to live, for the proxy routes (SPEC §8.5): one per route, per server process, so
// repeated card views do not spend GitHub quota or refetch a site. Server-only; nothing is shared between processes.

export interface Lru<V> {
  get(key: string): V | undefined
  set(key: string, value: V): void
}

/** Holds at most `max` entries, each for `ttlMs` from when it was set. A read makes an entry the newest; it does not renew its time. */
export function createLru<V>(max: number, ttlMs: number): Lru<V> {
  if (!Number.isInteger(max) || max < 1) throw new RangeError('max must be an integer of at least 1')
  if (!(ttlMs > 0)) throw new RangeError('ttlMs must be positive')
  // A Map iterates in insertion order, so the first key is always the least recently used.
  const entries = new Map<string, { value: V; expiresAt: number }>()
  return {
    get(key) {
      const entry = entries.get(key)
      if (!entry) return undefined
      if (Date.now() >= entry.expiresAt) {
        entries.delete(key)
        return undefined
      }
      entries.delete(key)
      entries.set(key, entry)
      return entry.value
    },
    set(key, value) {
      entries.delete(key)
      entries.set(key, { value, expiresAt: Date.now() + ttlMs })
      while (entries.size > max) {
        const oldest = entries.keys().next()
        if (oldest.done) break
        entries.delete(oldest.value)
      }
    },
  }
}

/**
 * An LRU (`max`, `ttlMs`) in front of `load`: a hit answers from memory, and parallel misses of one key share a single
 * load (two misses never both call upstream). A failed load is not kept.
 */
export function createCachedLoader<V>(max: number, ttlMs: number): (key: string, load: () => Promise<V>) => Promise<V> {
  const cache = createLru<V>(max, ttlMs)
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
