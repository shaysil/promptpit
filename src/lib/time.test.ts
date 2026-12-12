import { beforeAll, describe, expect, it } from 'vitest'
import { i18n, initI18n } from '@/i18n'
import { longAgo, shortAgo, shortAgoPhrase } from './time'

const NOW = new Date('2026-12-08T12:00:00Z')
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()

beforeAll(async () => {
  await initI18n('en')
  await i18n.loadLanguages('he') // Hebrew is loaded on demand (src/i18n/index.ts); these tests read it by name.
})

describe('shortAgo', () => {
  it.each([
    [0, 'now'],
    [5, '5 min'],
    [59, '59 min'],
    [60, '1 h'],
    [23 * 60, '23 h'],
    [24 * 60, '1 d'],
    [6 * 24 * 60, '6 d'],
    [7 * 24 * 60 - 1, '6 d'],
    [7 * 24 * 60, '1 w'],
    [40 * 24 * 60, '5 w'],
    [51 * 7 * 24 * 60, '51 w'],
    [52 * 7 * 24 * 60 - 1, '51 w'],
  ])('%i minutes ago reads "%s"', (minutes, text) => {
    expect(shortAgo(ago(minutes), i18n.t, 'en', NOW)).toBe(text)
  })

  it('from 52 weeks on reads a short date with its year, in the given language', () => {
    const iso = ago(52 * 7 * 24 * 60)
    expect(shortAgo(iso, i18n.t, 'en', NOW)).toBe('Dec 9, 2025')
    expect(shortAgo(iso, i18n.getFixedT('he'), 'he', NOW)).toBe(
      new Intl.DateTimeFormat('he', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)),
    )
  })

  it('treats a time slightly in the future (clock skew) as now', () => {
    expect(shortAgo(ago(-3), i18n.t, 'en', NOW)).toBe('now')
  })

  it('uses the Hebrew units', () => {
    const he = i18n.getFixedT('he')
    expect(shortAgo(ago(120), he, 'he', NOW)).toBe('2 שע׳')
    expect(shortAgo(ago(3 * 24 * 60), he, 'he', NOW)).toBe('3 ימ׳')
    expect(shortAgo(ago(14 * 24 * 60), he, 'he', NOW)).toBe('2 שב׳')
  })
})

describe('shortAgoPhrase (the post card header)', () => {
  it.each([
    [0, 'now'],
    [5 * 60, '5 h ago'],
    [4 * 24 * 60, '4 d ago'],
    [14 * 24 * 60, '2 w ago'],
  ])('%i minutes ago reads "%s"', (minutes, text) => {
    expect(shortAgoPhrase(ago(minutes), i18n.t, 'en', NOW)).toBe(text)
  })

  it('has no "ago" on a date, and uses the Hebrew units with their own order', () => {
    expect(shortAgoPhrase(ago(52 * 7 * 24 * 60), i18n.t, 'en', NOW)).toBe('Dec 9, 2025')
    expect(shortAgoPhrase(ago(5 * 60), i18n.getFixedT('he'), 'he', NOW)).toBe('לפני 5 שע׳')
  })
})

describe('longAgo', () => {
  it('words the time in the given language', () => {
    expect(longAgo(ago(24 * 60), 'en', NOW)).toBe('yesterday')
    expect(longAgo(ago(3 * 60), 'en', NOW)).toBe('3 hours ago')
    expect(longAgo(ago(24 * 60), 'he', NOW)).toBe('אתמול')
    expect(longAgo(ago(70 * 24 * 60), 'en', NOW)).toBe('2 months ago')
    expect(longAgo(ago(800 * 24 * 60), 'en', NOW)).toBe('2 years ago')
  })
})
