import { describe, expect, it } from 'vitest'
import { createMemoryLimiter } from './memory-rate.ts'

describe('createMemoryLimiter', () => {
  it('allows `max` hits in the window and refuses the next one', () => {
    let t = 1_000
    const limiter = createMemoryLimiter({ max: 3, windowMs: 60_000 }, () => t)
    expect([1, 2, 3].map(() => limiter.hit('a'))).toEqual([true, true, true])
    expect(limiter.hit('a')).toBe(false)
    t += 59_999
    expect(limiter.hit('a')).toBe(false)
  })

  it('a refused hit is not counted: the window frees up when the old hits age out', () => {
    let t = 0
    const limiter = createMemoryLimiter({ max: 2, windowMs: 1_000 }, () => t)
    expect(limiter.hit('a')).toBe(true) // t = 0
    t = 500
    expect(limiter.hit('a')).toBe(true) // t = 500
    expect(limiter.hit('a')).toBe(false)
    expect(limiter.hit('a')).toBe(false)
    t = 1_000 // the hit at 0 is out of the window; the one at 500 stays
    expect(limiter.hit('a')).toBe(true)
    expect(limiter.hit('a')).toBe(false)
    t = 1_500
    expect(limiter.hit('a')).toBe(true)
  })

  it('keeps each key apart', () => {
    const limiter = createMemoryLimiter({ max: 1, windowMs: 60_000 }, () => 0)
    expect(limiter.hit('a')).toBe(true)
    expect(limiter.hit('b')).toBe(true)
    expect(limiter.hit('a')).toBe(false)
    expect(limiter.hit('b')).toBe(false)
  })

  it('forgets idle keys so the map does not grow without bound', () => {
    let t = 0
    const limiter = createMemoryLimiter({ max: 1, windowMs: 1_000 }, () => t)
    for (let i = 0; i < 5_000; i++) limiter.hit(`user-${i}`)
    expect(limiter.size()).toBe(5_000)
    t = 10_000
    limiter.hit('later')
    expect(limiter.size()).toBeLessThan(5_000)
  })
})
