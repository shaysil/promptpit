import { describe, expect, it } from 'vitest'
import { isAdminEmail } from './admin-emails.ts'
import { inviteCodeMatches } from './invite.ts'

describe('inviteCodeMatches', () => {
  it('trims and ignores case on both sides', () => {
    expect(inviteCodeMatches(' cohort-7 ', 'Cohort-7')).toBe(true)
    expect(inviteCodeMatches('COHORT-7', ' cohort-7')).toBe(true)
  })

  it('rejects a wrong, empty, blank, missing or non-string code', () => {
    for (const given of ['wrong', 'cohort-8', 'cohort-7x', 'cohort 7', '', '   ', undefined, null, 7, {}, ['cohort-7']]) {
      expect(inviteCodeMatches(given, 'Cohort-7')).toBe(false)
    }
  })

  it('never matches when the expected code is unset or blank', () => {
    expect(inviteCodeMatches('', undefined)).toBe(false)
    expect(inviteCodeMatches('anything', undefined)).toBe(false)
    expect(inviteCodeMatches('', '')).toBe(false)
    expect(inviteCodeMatches('  ', '  ')).toBe(false)
  })

  it('compares without throwing on codes of different lengths and non-ASCII text', () => {
    expect(inviteCodeMatches('a', 'a-much-longer-code')).toBe(false)
    expect(inviteCodeMatches('קוד-7', 'קוד-7')).toBe(true)
  })
})

describe('isAdminEmail', () => {
  it('is trimmed and case-insensitive', () => {
    expect(isAdminEmail(' Owner@X.io ', ['owner@x.io'])).toBe(true)
    expect(isAdminEmail('owner@x.io', ['  OWNER@x.io'])).toBe(true)
  })

  it('is false for other emails, an empty list and a blank email', () => {
    expect(isAdminEmail('maya@x.io', ['owner@x.io'])).toBe(false)
    expect(isAdminEmail('owner@x.io', [])).toBe(false)
    expect(isAdminEmail('', [''])).toBe(false)
  })
})
