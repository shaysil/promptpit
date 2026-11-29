import { beforeEach, describe, expect, it } from 'vitest'
import { detectLanguage, dirFor, i18n, initI18n, initialLanguage, setLanguage } from './index'
import { readUiPrefs } from '@/data/ui-prefs'
import en from './en.json'
import he from './he.json'

type Tree = { [k: string]: string | Tree }

function flatten(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([k, v]) =>
    typeof v === 'string' ? [prefix + k] : flatten(v, `${prefix}${k}.`),
  )
}

function values(tree: Tree): string[] {
  return Object.values(tree).flatMap((v) => (typeof v === 'string' ? [v] : values(v)))
}

const PLURAL = /_(zero|one|two|few|many|other)$/

describe('detectLanguage', () => {
  it('picks Hebrew when the first Hebrew-like entry starts with he', () => {
    expect(detectLanguage(['he-IL', 'en'])).toBe('he')
    expect(detectLanguage(['en-US', 'he'])).toBe('he')
    expect(detectLanguage(['HE'])).toBe('he')
  })
  it('falls back to English', () => {
    expect(detectLanguage(['en-US'])).toBe('en')
    expect(detectLanguage([])).toBe('en')
    expect(detectLanguage(['fr', 'hebrew-ish'])).toBe('en')
  })
})

describe('dirFor', () => {
  it('maps languages to direction', () => {
    expect(dirFor('he')).toBe('rtl')
    expect(dirFor('en')).toBe('ltr')
  })
})

describe('language switching', () => {
  beforeEach(async () => {
    localStorage.clear()
    await initI18n('en')
  })

  it('initI18n sets lang and dir and translates', () => {
    expect(document.documentElement.lang).toBe('en')
    expect(document.documentElement.dir).toBe('ltr')
    expect(i18n.t('nav.feed')).toBe('Feed')
  })

  it('setLanguage("he") flips lang, dir, strings and persists', async () => {
    await setLanguage('he')
    expect(document.documentElement.dir).toBe('rtl')
    expect(document.documentElement.lang).toBe('he')
    expect(i18n.t('nav.feed')).toBe(he.nav.feed)
    expect(readUiPrefs().language).toBe('he')
    await setLanguage('en')
    expect(document.documentElement.dir).toBe('ltr')
    expect(readUiPrefs().language).toBe('en')
  })

  it('uses Hebrew one/two/other plurals', async () => {
    await setLanguage('he')
    expect(i18n.t('alerts.unreadCount', { count: 1 })).toBe(he.alerts.unreadCount_one)
    expect(i18n.t('alerts.unreadCount', { count: 2 })).toBe(he.alerts.unreadCount_two)
    expect(i18n.t('alerts.unreadCount', { count: 5 })).toBe('5 התראות שלא נקראו')
  })

  it('uses English one/other plurals', () => {
    expect(i18n.t('alerts.unreadCount', { count: 1 })).toBe('1 unread alert')
    expect(i18n.t('alerts.unreadCount', { count: 3 })).toBe('3 unread alerts')
  })

  it('initialLanguage prefers the saved choice, then the browser, then English', async () => {
    await setLanguage('he')
    expect(initialLanguage()).toBe('he')
    localStorage.clear()
    expect(initialLanguage()).toBe(detectLanguage(navigator.languages))
  })
})

describe('key parity', () => {
  const enKeys = flatten(en as Tree)
  const heKeys = flatten(he as Tree)
  const base = (k: string) => k.replace(PLURAL, '')
  const enPluralBases = new Set(enKeys.filter((k) => PLURAL.test(k)).map(base))

  it('has the same base keys in both files', () => {
    expect([...new Set(heKeys.map(base))].sort()).toEqual([...new Set(enKeys.map(base))].sort())
  })

  it('gives Hebrew one, two and other wherever English has plural forms', () => {
    expect(enPluralBases.size).toBeGreaterThan(0)
    for (const b of enPluralBases) {
      for (const form of ['one', 'two', 'other']) expect(heKeys, `${b}_${form}`).toContain(`${b}_${form}`)
      for (const form of ['one', 'other']) expect(enKeys, `${b}_${form}`).toContain(`${b}_${form}`)
    }
  })

  it('has no Hebrew plural forms where English has none', () => {
    for (const k of heKeys.filter((k) => PLURAL.test(k))) expect(enPluralBases.has(base(k)), k).toBe(true)
  })

  it('has no empty strings', () => {
    for (const s of [...values(en as Tree), ...values(he as Tree)]) expect(s.trim()).not.toBe('')
  })
})
