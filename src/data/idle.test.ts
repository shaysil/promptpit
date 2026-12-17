import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { APP_IDLE_SIGN_OUT_MS as LIMIT } from '@shared/rules/session.ts'
import { clearIdleNotice, forgetActivity, idleSignedOut, startIdleWatch } from './idle'

const H = 3_600_000
const MIN = 60_000
const GAP = 2 * H // well past the limit
const START = new Date('2026-12-17T08:00:00Z').getTime()

let signOut: ReturnType<typeof vi.fn>
let expire: ReturnType<typeof vi.fn<() => void>>
let keepAlive: ReturnType<typeof vi.fn<() => void>>
let stop: (() => void) | undefined

const start = () => (stop = startIdleWatch({ signOut: signOut as () => Promise<void>, expire, keepAlive }))
const lastActive = () => Number(localStorage.getItem('pp.lastActive'))
const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers({ now: START })
  localStorage.clear()
  signOut = vi.fn(() => Promise.resolve())
  expire = vi.fn<() => void>()
  keepAlive = vi.fn<() => void>()
})
afterEach(() => {
  stop?.()
  stop = undefined
  setVisibility('visible')
  vi.useRealTimers()
})

describe('at start', () => {
  it('stamps now when nothing is stored (a new sign-in), and does not sign out', () => {
    start()
    expect(lastActive()).toBe(START)
    expect(signOut).not.toHaveBeenCalled()
  })

  it('signs out when the last activity was long ago, and leaves the notice flag', () => {
    localStorage.setItem('pp.lastActive', String(START - GAP))
    start()
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(idleSignedOut()).toBe(true)
    // The next sign-in starts a fresh count.
    expect(localStorage.getItem('pp.lastActive')).toBeNull()
  })

  it('keeps a person who was active just under the limit ago', () => {
    localStorage.setItem('pp.lastActive', String(START - LIMIT + MIN))
    start()
    expect(signOut).not.toHaveBeenCalled()
  })
})

describe('while open', () => {
  it('signs out at the limit after the last activity, found by the minute timer', () => {
    start()
    vi.advanceTimersByTime(LIMIT - MIN)
    expect(signOut).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2 * MIN)
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it.each(['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'])('%s counts as activity', (name) => {
    start()
    vi.advanceTimersByTime(40 * MIN)
    document.body.dispatchEvent(new Event(name, { bubbles: true }))
    expect(lastActive()).toBe(START + 40 * MIN)
    vi.advanceTimersByTime(LIMIT - 5 * MIN)
    expect(signOut).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10 * MIN)
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('writes the activity at most once a minute', () => {
    start()
    const set = vi.spyOn(Storage.prototype, 'setItem')
    for (let i = 0; i < 50; i += 1) window.dispatchEvent(new Event('wheel'))
    expect(set).not.toHaveBeenCalled() // the start stamp was under a minute ago
    vi.advanceTimersByTime(MIN)
    for (let i = 0; i < 50; i += 1) window.dispatchEvent(new Event('wheel'))
    expect(set).toHaveBeenCalledTimes(1)
    set.mockRestore()
  })

  it('does not count a tab becoming visible as activity, but checks then', () => {
    start()
    setVisibility('hidden')
    // A sleeping tab: its timer did not run, and the clock moved on.
    vi.setSystemTime(START + GAP)
    expect(signOut).not.toHaveBeenCalled()
    setVisibility('visible')
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('checks at focus', () => {
    start()
    vi.setSystemTime(START + GAP)
    window.dispatchEvent(new Event('focus'))
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('lets the first click after a long sleep sign out, not revive the session', () => {
    start()
    vi.setSystemTime(START + 5 * H)
    window.dispatchEvent(new Event('pointerdown'))
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(lastActive()).toBe(0) // forgotten, not re-stamped
  })

  it('takes activity from another tab (the shared stored time)', () => {
    start()
    vi.advanceTimersByTime(LIMIT - 10 * MIN)
    localStorage.setItem('pp.lastActive', String(Date.now()))
    vi.advanceTimersByTime(LIMIT - 20 * MIN)
    expect(signOut).not.toHaveBeenCalled()
  })

  it('signs out once only', () => {
    start()
    vi.advanceTimersByTime(4 * H)
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('drops the session here when the server could not be reached', async () => {
    signOut.mockRejectedValue(new Error('offline'))
    localStorage.setItem('pp.lastActive', String(START - GAP))
    start()
    await vi.advanceTimersByTimeAsync(0)
    expect(expire).toHaveBeenCalledTimes(1)
  })

  it('follows another tab that signed out for idleness', () => {
    start()
    window.dispatchEvent(new StorageEvent('storage', { key: 'pp.idleOut', newValue: '1' }))
    expect(expire).toHaveBeenCalledTimes(1)
    expect(signOut).not.toHaveBeenCalled()
  })

  it('stops listening and checking after the stop function', () => {
    start()
    stop?.()
    vi.advanceTimersByTime(5 * H)
    window.dispatchEvent(new Event('focus'))
    expect(signOut).not.toHaveBeenCalled()
  })
})

describe('keeping the server session alive', () => {
  it('reads the session every 30 min while the person is active', () => {
    start()
    for (let i = 0; i < 4; i += 1) {
      vi.advanceTimersByTime(25 * MIN)
      window.dispatchEvent(new Event('keydown'))
      vi.advanceTimersByTime(5 * MIN)
    }
    expect(keepAlive.mock.calls.length).toBeGreaterThanOrEqual(3)
  })

  it('does not read it for a person who has been idle for 40 min', () => {
    start()
    vi.advanceTimersByTime(40 * MIN)
    expect(keepAlive).not.toHaveBeenCalled()
  })
})

describe('the notice flag', () => {
  it('is set by an idle sign-out and cleared by clearIdleNotice', () => {
    expect(idleSignedOut()).toBe(false)
    localStorage.setItem('pp.lastActive', String(START - GAP))
    start()
    expect(idleSignedOut()).toBe(true)
    clearIdleNotice()
    expect(idleSignedOut()).toBe(false)
  })
  it('forgetActivity removes the stored time', () => {
    localStorage.setItem('pp.lastActive', '5')
    forgetActivity()
    expect(localStorage.getItem('pp.lastActive')).toBeNull()
  })
})
