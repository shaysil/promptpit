// The first-content gate (SPEC §10.2): shut by the app at start, open for everything else.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FALLBACK_MS, afterFirstContent, armFirstContentGate, firstContentShown, markFirstContent } from './first-content'
import { whenIdle } from './deferred'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  markFirstContent()
  vi.useRealTimers()
})

describe('first-content gate', () => {
  it('is open until the app arms it, so a component under test reads at once', () => {
    expect(firstContentShown()).toBe(true)
    const task = vi.fn()
    afterFirstContent(task)
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('holds work until the first content is marked, then runs it once', () => {
    armFirstContentGate()
    const task = vi.fn()
    afterFirstContent(task)
    expect(task).not.toHaveBeenCalled()
    markFirstContent()
    markFirstContent()
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('opens by itself after the fallback time, so a screen with no feed is not held for good', () => {
    armFirstContentGate()
    const task = vi.fn()
    afterFirstContent(task)
    vi.advanceTimersByTime(FALLBACK_MS - 1)
    expect(task).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('a cancelled wait never runs', () => {
    armFirstContentGate()
    const task = vi.fn()
    afterFirstContent(task)()
    markFirstContent()
    expect(task).not.toHaveBeenCalled()
  })
})

describe('whenIdle', () => {
  it('starts no prefetch before the first content is shown', () => {
    armFirstContentGate()
    const task = vi.fn()
    whenIdle(task)
    vi.advanceTimersByTime(FALLBACK_MS - 100)
    expect(task).not.toHaveBeenCalled()
    markFirstContent()
    vi.advanceTimersByTime(2000)
    expect(task).toHaveBeenCalledTimes(1)
  })
})
