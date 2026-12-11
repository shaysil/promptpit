import { afterEach, describe, expect, it } from 'vitest'
import { lastSignedInId, rememberSession, wasSignedIn } from './session-hint'

afterEach(() => localStorage.clear())

const INFO = { user: { id: '01JABCDEFGHJKMNPQRSTVWXYZ0', displayName: 'Maya', handle: 'maya' }, email: 'maya@example.test', onboarded: true }

describe('session hint (§6.13)', () => {
  it('stores only the onboarded member’s id: no name, handle, email or token', () => {
    expect(lastSignedInId()).toBeUndefined()
    expect(wasSignedIn()).toBe(false)
    rememberSession(INFO)
    expect(lastSignedInId()).toBe(INFO.user.id)
    expect(wasSignedIn()).toBe(true)
    expect(Object.keys(localStorage)).toEqual(['pp.signedIn'])
    expect(localStorage.getItem('pp.signedIn')).toBe(INFO.user.id)
  })

  it('is cleared by "nobody" and by an account that is not onboarded', () => {
    rememberSession(INFO)
    rememberSession(null)
    expect(lastSignedInId()).toBeUndefined()
    rememberSession(INFO)
    rememberSession({ ...INFO, onboarded: false })
    expect(lastSignedInId()).toBeUndefined()
    expect(localStorage.getItem('pp.signedIn')).toBeNull()
  })

  it('ignores a stored value that is not an id', () => {
    localStorage.setItem('pp.signedIn', '')
    expect(lastSignedInId()).toBeUndefined()
    localStorage.setItem('pp.signedIn', 'x'.repeat(200))
    expect(lastSignedInId()).toBeUndefined()
  })
})
