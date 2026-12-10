import { describe, expect, it } from 'vitest'
import { isAdminEmail } from './admin-emails.ts'
import { inviteCodeMatches, inviteProof, inviteProofMatches } from './invite.ts'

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

describe('invite proof', () => {
  const secret = 's'.repeat(32)
  const proof = () => inviteProof('Cohort-7', secret)

  it('is a keyed digest of the normalized code', () => {
    expect(proof()).toMatch(/^[0-9a-f]{64}$/)
    expect(inviteProof(' cohort-7 ', secret)).toBe(proof())
    expect(inviteProof('Cohort-7', 't'.repeat(32))).not.toBe(proof())
    expect(inviteProof('cohort-8', secret)).not.toBe(proof())
  })

  it('matches only the current code under the same secret', () => {
    expect(inviteProofMatches(proof(), 'COHORT-7', secret)).toBe(true)
    expect(inviteProofMatches(proof(), 'cohort-8', secret)).toBe(false)
    expect(inviteProofMatches(proof(), 'Cohort-7', 't'.repeat(32))).toBe(false)
    expect(inviteProofMatches(proof(), undefined, secret)).toBe(false)
    for (const given of ['Cohort-7', proof().slice(1), '', undefined, null, 7, [proof()]]) {
      expect(inviteProofMatches(given, 'Cohort-7', secret)).toBe(false)
    }
  })

  it('never matches a blank current code, even with the proof of one', () => {
    expect(inviteProofMatches(inviteProof('  ', secret), '  ', secret)).toBe(false)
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
