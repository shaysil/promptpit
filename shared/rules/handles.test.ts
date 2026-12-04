import { describe, expect, it } from 'vitest'
import { handleSchema } from '../domain/schemas.ts'
import { handleFromName, nextHandleCandidate } from './handles.ts'

describe('handleFromName', () => {
  it('slugs the name', () => {
    expect(handleFromName('Maya Rosen', 'm@x.io')).toBe('maya-rosen')
  })
  it('falls back to the email local part for a name with no ASCII letters', () => {
    expect(handleFromName('יעל כהן', 'yael.k@x.com')).toBe('yael-k')
  })
  it('folds accents to ASCII', () => {
    expect(handleFromName('José Núñez', 'j@x.io')).toBe('jose-nunez')
  })
  it('drops every combining mark, not just the accents', () => {
    expect(handleFromName('abc\u20DDd', 'x@y.io')).toBe('abcd') // U+20DD combining enclosing circle
  })
  it("is 'member' when the name and the email both give something too short or reserved", () => {
    expect(handleFromName('Al', 'al@x.io')).toBe('member')
    expect(handleFromName('Admin', 'admin@x.io')).toBe('member')
    expect(handleFromName('', 'x@x.io')).toBe('member')
    expect(handleFromName('---', '@x.io')).toBe('member')
  })
  it('uses the email when the name slug is reserved or too short but the email is fine', () => {
    expect(handleFromName('Admin', 'real.person@x.io')).toBe('real-person')
    expect(handleFromName('Al', 'alexander@x.io')).toBe('alexander')
  })
  it('collapses runs of other characters and trims hyphens', () => {
    expect(handleFromName('  Maya   (R.)  Rosen!! ', 'm@x.io')).toBe('maya-r-rosen')
    expect(handleFromName('__Maya__', 'm@x.io')).toBe('maya')
  })
  it('cuts to 30 characters without a trailing hyphen', () => {
    const long = handleFromName('a'.repeat(29) + ' ' + 'b'.repeat(10), 'm@x.io')
    expect(long.length).toBeLessThanOrEqual(30)
    expect(long.endsWith('-')).toBe(false)
    expect(handleFromName('x'.repeat(50), 'm@x.io')).toBe('x'.repeat(30))
  })
  it('handles an email local part with a plus tag, and an email without @', () => {
    expect(handleFromName('Al', 'maya+test@x.io')).toBe('maya-test')
    expect(handleFromName('Al', 'nomailbox')).toBe('nomailbox')
  })
  it('always produces a valid handle', () => {
    for (const [name, email] of [
      ['Maya Rosen', 'm@x.io'],
      ['יעל כהן', 'yael.k@x.com'],
      ['José Núñez', 'j@x.io'],
      ['Al', 'al@x.io'],
      ['Admin', 'admin@x.io'],
      ['😀😀😀', '😀@x.io'],
      ['Ünïcödé Ñame', 'a@b.c'],
      ['y'.repeat(80), 'z@z.zz'],
    ] as const) {
      const h = handleFromName(name, email)
      expect(handleSchema.safeParse(h).success, `${name} -> ${h}`).toBe(true)
    }
  })
})

describe('nextHandleCandidate', () => {
  it('attempt 1 is the base', () => {
    expect(nextHandleCandidate('maya', 1)).toBe('maya')
  })
  it('attempt n appends -n', () => {
    expect(nextHandleCandidate('maya', 2)).toBe('maya-2')
    expect(nextHandleCandidate('maya', 15)).toBe('maya-15')
  })
  it('cuts a 30-character base so the result stays within 30', () => {
    const two = nextHandleCandidate('a'.repeat(30), 2)
    expect(two).toHaveLength(30)
    expect(two.endsWith('-2')).toBe(true)
    const many = nextHandleCandidate('a'.repeat(30), 123)
    expect(many).toHaveLength(30)
    expect(many.endsWith('-123')).toBe(true)
  })
  it('never leaves a double hyphen where the base was cut', () => {
    const base = 'a'.repeat(27) + '-bc' // the cut for '-2' lands right after the hyphen
    const out = nextHandleCandidate(base, 2)
    expect(out).not.toContain('--')
    expect(handleSchema.safeParse(out).success).toBe(true)
  })
  it('treats attempts below 1 or not a number as the base', () => {
    expect(nextHandleCandidate('maya', 0)).toBe('maya')
    expect(nextHandleCandidate('maya', -3)).toBe('maya')
    expect(nextHandleCandidate('maya', NaN)).toBe('maya')
  })
})
