import { afterEach, describe, expect, it } from 'vitest'
import { rememberSession, wasSignedIn } from './session-hint'

afterEach(() => localStorage.clear())

describe('session hint (§6.13)', () => {
  it('remembers an onboarded member as a flag only, and forgets on nobody or not onboarded', () => {
    expect(wasSignedIn()).toBe(false)
    rememberSession({ onboarded: true })
    expect(wasSignedIn()).toBe(true)
    expect(Object.keys(localStorage)).toEqual(['pp.signedIn'])
    expect(localStorage.getItem('pp.signedIn')).toBe('1')
    rememberSession({ onboarded: false })
    expect(wasSignedIn()).toBe(false)
    rememberSession({ onboarded: true })
    rememberSession(null)
    expect(wasSignedIn()).toBe(false)
  })
})
