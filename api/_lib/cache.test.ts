import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCachedLoader, createLru } from './cache.ts'

describe('createLru', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('returns what was set, and undefined for an unknown key', () => {
    const lru = createLru<number>(2, 1000)
    lru.set('a', 1)
    expect(lru.get('a')).toBe(1)
    expect(lru.get('b')).toBeUndefined()
  })

  it('evicts the oldest entry past max', () => {
    const lru = createLru<number>(2, 1000)
    lru.set('a', 1)
    lru.set('b', 2)
    lru.set('c', 3)
    expect(lru.get('a')).toBeUndefined()
    expect(lru.get('b')).toBe(2)
    expect(lru.get('c')).toBe(3)
  })

  it('counts a read as use: the least recently used entry goes first', () => {
    const lru = createLru<number>(2, 1000)
    lru.set('a', 1)
    lru.set('b', 2)
    lru.get('a')
    lru.set('c', 3)
    expect(lru.get('b')).toBeUndefined()
    expect(lru.get('a')).toBe(1)
  })

  it('overwriting a key keeps the size and renews its time', () => {
    const lru = createLru<number>(2, 1000)
    lru.set('a', 1)
    lru.set('b', 2)
    vi.advanceTimersByTime(800)
    lru.set('a', 10)
    vi.advanceTimersByTime(300)
    expect(lru.get('a')).toBe(10)
    expect(lru.get('b')).toBeUndefined()
  })

  it('expires entries after ttlMs', () => {
    const lru = createLru<string>(5, 1000)
    lru.set('a', 'x')
    vi.advanceTimersByTime(999)
    expect(lru.get('a')).toBe('x')
    vi.advanceTimersByTime(1)
    expect(lru.get('a')).toBeUndefined()
  })

  it('a read does not extend the time to live', () => {
    const lru = createLru<string>(5, 1000)
    lru.set('a', 'x')
    vi.advanceTimersByTime(600)
    lru.get('a')
    vi.advanceTimersByTime(600)
    expect(lru.get('a')).toBeUndefined()
  })

  it('rejects a max below 1 and a non-positive ttl', () => {
    expect(() => createLru(0, 1000)).toThrow()
    expect(() => createLru(1, 0)).toThrow()
  })
})

describe('createCachedLoader', () => {
  it('loads once for parallel misses, serves the cache after, and never caches a failure', async () => {
    const load = vi.fn(async (key: string) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      if (key === 'bad') throw new Error('boom')
      return key.toUpperCase()
    })
    const get = createCachedLoader<string>(10, 60_000)
    const [a, b] = await Promise.all([get('a', () => load('a')), get('a', () => load('a'))])
    expect([a, b]).toEqual(['A', 'A'])
    expect(await get('a', () => load('a'))).toBe('A')
    expect(load).toHaveBeenCalledTimes(1)

    await expect(get('bad', () => load('bad'))).rejects.toThrow('boom')
    await expect(get('bad', () => load('bad'))).rejects.toThrow('boom')
    expect(load).toHaveBeenCalledTimes(3)
  })
})
