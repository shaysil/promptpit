import { describe, expect, it } from 'vitest'
import { textDirection } from './direction.ts'

describe('textDirection (SPEC §9)', () => {
  it('is rtl for a Hebrew sentence that starts with an English term', () => {
    expect(textDirection('"No date" במקום לנחש, זה השינוי הכי חכם פה', 'ltr')).toBe('rtl')
  })
  it('follows the majority script, whatever the UI direction', () => {
    expect(textDirection('בניתי את זה', 'ltr')).toBe('rtl')
    expect(textDirection('I built this', 'rtl')).toBe('ltr')
    expect(textDirection('שלום, this is mostly an English sentence', 'rtl')).toBe('ltr')
  })
  it.each(['ltr', 'rtl'] as const)('falls back to the UI direction (%s) on a tie or with no letters', (ui) => {
    expect(textDirection('', ui)).toBe(ui)
    expect(textDirection('123 !? 🚀 -- 4.5', ui)).toBe(ui)
    expect(textDirection('ab אב', ui)).toBe(ui)
  })
  it('counts neither other scripts nor Hebrew points and punctuation', () => {
    expect(textDirection('Привет مرحبا', 'rtl')).toBe('rtl')
    expect(textDirection('Привет مرحبا', 'ltr')).toBe('ltr')
    // Two Hebrew letters carrying three points, against three Latin letters.
    expect(textDirection('שָׁלָ abc', 'rtl')).toBe('ltr')
    expect(textDirection('־׀׃ a', 'rtl')).toBe('ltr')
  })
  it('counts accented Latin letters', () => {
    expect(textDirection('éàü א', 'rtl')).toBe('ltr')
  })
  it('looks only at the first 200 characters', () => {
    expect(textDirection(`${'a'.repeat(3)}${' '.repeat(197)}${'א'.repeat(50)}`, 'rtl')).toBe('ltr')
    expect(textDirection(`${' '.repeat(199)}אabc`, 'ltr')).toBe('rtl')
  })
  it('counts a character outside the BMP as one character', () => {
    expect(textDirection(`${'🚀'.repeat(199)}אabc`, 'ltr')).toBe('rtl')
  })
  it('ignores links, so a short Hebrew caption with a long address stays right-to-left', () => {
    expect(textDirection('שווה לקרוא https://developer.mozilla.org/en-US/docs/Web/CSS', 'ltr')).toBe('rtl')
    expect(textDirection('www.example.com/a/very/long/path הנה', 'ltr')).toBe('rtl')
    // Only a link: no letters to count, so the UI direction.
    expect(textDirection('https://example.com/abc', 'rtl')).toBe('rtl')
    // The 200 characters are counted after the link is removed.
    expect(textDirection(`https://example.com/${'a'.repeat(300)} שלום`, 'ltr')).toBe('rtl')
  })
  it('ignores mention tokens, so a Hebrew sentence with a mention stays right-to-left', () => {
    const token = '<@01ARZ3NDEKTSV4RRFFQ69G5FAV>'
    expect(textDirection(`תודה ${token} על העזרה`, 'ltr')).toBe('rtl')
    expect(textDirection(`${token}${token}${token} אב`, 'ltr')).toBe('rtl')
    // Only a token: no letters to count, so the UI direction.
    expect(textDirection(token, 'rtl')).toBe('rtl')
    expect(textDirection(token, 'ltr')).toBe('ltr')
    // The 200 characters are counted after the tokens are removed.
    expect(textDirection(`${token.repeat(20)} שלום`, 'ltr')).toBe('rtl')
  })
  it('counts a hand-typed lookalike that is not a token', () => {
    expect(textDirection('אב <@bogus> cde', 'rtl')).toBe('ltr')
  })
})
