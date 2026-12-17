import { describe, expect, it } from 'vitest'
import { APP_IDLE_SIGN_OUT_MS, SESSION_MAX_IDLE_MS, SESSION_REFRESH_MS, isIdleExpired } from './session.ts'

const H = 3_600_000

describe('session limits', () => {
  it('has the owner numbers: 24 h server limit, 1 h refresh, 1 h app idle', () => {
    expect(SESSION_MAX_IDLE_MS).toBe(24 * H)
    expect(SESSION_REFRESH_MS).toBe(H)
    expect(APP_IDLE_SIGN_OUT_MS).toBe(H)
  })
})

describe('isIdleExpired', () => {
  const now = 1_000_000_000_000
  it('is false just under the limit and true at it', () => {
    expect(isIdleExpired(now, now - APP_IDLE_SIGN_OUT_MS + 1)).toBe(false)
    expect(isIdleExpired(now, now - APP_IDLE_SIGN_OUT_MS)).toBe(true)
    expect(isIdleExpired(now, now - 3 * H)).toBe(true)
  })
  it('is false with no, invalid or future activity time', () => {
    expect(isIdleExpired(now, undefined)).toBe(false)
    expect(isIdleExpired(now, Number.NaN)).toBe(false)
    expect(isIdleExpired(now, now + 5 * H)).toBe(false)
  })
  it('takes another limit', () => {
    expect(isIdleExpired(now, now - 10, 10)).toBe(true)
  })
})
