import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { detectLanguage, dirFor, i18n, initI18n, initialLanguage, setLanguage } from './index'
import { readUiPrefs } from '@/data/ui-prefs'
import en from './en.json'
import he from './he.json'
import marketEn from './market.en.json'
import marketHe from './market.he.json'
import { ensureMarketStrings } from './market'

type Tree = { [k: string]: string | Tree }

function isTree(v: unknown): v is Tree {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Flattens to dotted-key -> string. Throws on anything that is neither a string nor a plain object. */
function flattenEntries(tree: Tree, prefix = ''): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]): [string, string][] => {
    if (typeof v === 'string') return [[prefix + k, v]]
    if (isTree(v)) return flattenEntries(v, `${prefix}${k}.`)
    throw new Error(`Unsupported translation value at ${prefix}${k}: ${JSON.stringify(v)}`)
  })
}

function flatten(tree: Tree): string[] {
  return flattenEntries(tree).map(([k]) => k)
}

function values(tree: Tree): string[] {
  return flattenEntries(tree).map(([, v]) => v)
}

const vars = (s: string) => [...new Set([...s.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)].map((m) => m[1]!))].sort()

const PLURAL = /_(zero|one|two|few|many|other)$/

describe('detectLanguage', () => {
  it('picks Hebrew when the first supported entry is Hebrew', () => {
    expect(detectLanguage(['he-IL', 'en'])).toBe('he')
    expect(detectLanguage(['HE'])).toBe('he')
    expect(detectLanguage(['iw'])).toBe('he')
    expect(detectLanguage(['fr', 'he-IL'])).toBe('he')
  })
  it('lets the top supported language win', () => {
    expect(detectLanguage(['en-US', 'he'])).toBe('en')
    expect(detectLanguage(['he', 'en'])).toBe('he')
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
    expect(i18n.t('alerts.unreadCount', { count: 20 })).toBe('20 התראות שלא נקראו')
  })

  it('uses English one/other plurals', () => {
    expect(i18n.t('alerts.unreadCount', { count: 1 })).toBe('1 unread alert')
    expect(i18n.t('alerts.unreadCount', { count: 3 })).toBe('3 unread alerts')
  })

  it('keeps <html lang dir> in sync on any changeLanguage', async () => {
    await i18n.changeLanguage('he')
    expect(document.documentElement.dir).toBe('rtl')
    expect(document.documentElement.lang).toBe('he')
    await i18n.changeLanguage('en')
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('resolves regional tags like he-IL to Hebrew', async () => {
    await i18n.changeLanguage('he-IL')
    expect(i18n.t('nav.feed')).toBe(he.nav.feed)
    expect(document.documentElement.dir).toBe('rtl')
  })

  it('rejects an unknown translation key at typecheck time', () => {
    // @ts-expect-error nav.doesNotExist is not a key in en.json
    i18n.t('nav.doesNotExist')
  })
})

describe('initial language and no-persist', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('uses the browser language when nothing is saved, without persisting it', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['he-IL'])
    expect(initialLanguage()).toBe('he')
    await initI18n(initialLanguage())
    expect(document.documentElement.dir).toBe('rtl')
    expect(readUiPrefs().language).toBeUndefined()
    await initI18n('en')
  })

  it('a saved choice beats the browser language', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['he-IL'])
    await setLanguage('en')
    expect(initialLanguage()).toBe('en')
  })

  it('falls back to English for an unsupported browser language', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-FR'])
    expect(initialLanguage()).toBe('en')
  })
})

// The entry files, and the lazy market files (loaded by `ensureMarketStrings`), follow the same rules.
for (const [title, enTree, heTree] of [
  ['key parity', en, he],
  ['key parity of the lazy market strings', marketEn, marketHe],
] as const) {
describe(title, () => {
  const enKeys = flatten(enTree as Tree)
  const heKeys = flatten(heTree as Tree)
  const base = (k: string) => k.replace(PLURAL, '')
  const enPluralBases = new Set(enKeys.filter((k) => PLURAL.test(k)).map(base))

  it('has the same base keys in both files', () => {
    expect([...new Set(heKeys.map(base))].sort()).toEqual([...new Set(enKeys.map(base))].sort())
  })

  it('gives Hebrew one, two and other wherever English has plural forms', () => {
    if (enTree === en) expect(enPluralBases.size).toBeGreaterThan(0)
    for (const b of enPluralBases) {
      for (const form of ['one', 'two', 'other']) expect(heKeys, `${b}_${form}`).toContain(`${b}_${form}`)
      for (const form of ['one', 'other']) expect(enKeys, `${b}_${form}`).toContain(`${b}_${form}`)
    }
  })

  it('has no Hebrew plural forms where English has none', () => {
    for (const k of heKeys.filter((k) => PLURAL.test(k))) expect(enPluralBases.has(base(k)), k).toBe(true)
  })

  it('uses the same {{variables}} in both languages for every non-plural key and _other form', () => {
    const enMap = new Map(flattenEntries(enTree as Tree))
    const heMap = new Map(flattenEntries(heTree as Tree))
    for (const [k, v] of enMap) {
      if (PLURAL.test(k) && !k.endsWith('_other')) continue
      expect(vars(heMap.get(k) ?? ''), k).toEqual(vars(v))
    }
  })

  it('has no empty strings', () => {
    for (const s of [...values(enTree as Tree), ...values(heTree as Tree)]) expect(s.trim()).not.toBe('')
  })
})
}

describe('the lazy market strings (market.en.json, market.he.json)', () => {
  const enKeys = flatten(marketEn as Tree)
  const heKeys = flatten(marketHe as Tree)

  it('never repeat a key of the entry files (the entry file would win, and the budget is wasted)', () => {
    const entry = new Set(flatten(en as Tree))
    for (const k of enKeys) expect(entry.has(k), k).toBe(false)
    const entryHe = new Set(flatten(he as Tree))
    for (const k of heKeys) expect(entryHe.has(k), k).toBe(false)
  })

  it('load on demand, in the current language and again after a language change', async () => {
    await initI18n('en')
    await ensureMarketStrings()
    expect(i18n.t('composer.listing.title')).toBe(marketEn.composer.listing.title)
    expect(i18n.t('nav.feed')).toBe('Feed')
    await setLanguage('he')
    await ensureMarketStrings()
    expect(i18n.t('composer.listing.title')).toBe(marketHe.composer.listing.title)
    await setLanguage('en')
  })

  it('cover every literal composer.* and market.* key that the composer, market and edit code asks for (no raw key on first render)', async () => {
    await initI18n('en')
    await ensureMarketStrings()
    const sources = import.meta.glob<string>(['/src/features/{composer,market,post-card}/**/*.{ts,tsx}', '!/src/**/*.test.*'], {
      query: '?raw',
      import: 'default',
      eager: true,
    })
    const files = Object.keys(sources)
    expect(files.length).toBeGreaterThan(10)
    const missing: string[] = []
    for (const file of files) {
      for (const match of sources[file]!.matchAll(/\bt\(\s*'((?:composer|market)\.[A-Za-z0-9_.]+)'/g)) {
        if (!i18n.exists(match[1]!) && !i18n.exists(match[1]!, { count: 2 })) missing.push(`${file}: ${match[1]}`)
      }
      // Error keys named in a type or a return, as in validate.ts and useComposer.ts.
      for (const match of sources[file]!.matchAll(/'(composer\.error\.[A-Za-z0-9_]+)'/g)) {
        if (!i18n.exists(match[1]!) && !i18n.exists(match[1]!, { count: 2 })) missing.push(`${file}: ${match[1]}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('keep every key of the code outside the lazy screens in en.json alone: only a screen behind ensureMarketStrings may use market.*.json', () => {
    // The screens behind `ensureMarketStrings()` (src/features/composer/load.ts) and the shared pieces they own.
    const behind = /^\/src\/(features\/composer\/|features\/market\/(ListingFields|ListingDialog|MarketPanel|ListingNotes|MarketTabs|ReviewsTab|RatingForm|ReviewItem|RatingStars|PrimaryAction|MarketPage|MarketSearch|CategoryChips|SortMenu|MarketViewTabs|ListingCard|load)|features\/post-card\/(EditPostDialog|edit-post)|app\/dev\/)/
    const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.*'], { query: '?raw', import: 'default', eager: true })
    const entryKeys = new Set(flatten(en as Tree))
    const exists = (key: string) => entryKeys.has(key) || ['zero', 'one', 'two', 'few', 'many', 'other'].some((form) => entryKeys.has(`${key}_${form}`))
    const wrong: string[] = []
    let checked = 0
    for (const [file, text] of Object.entries(sources)) {
      if (behind.test(file)) continue
      for (const match of text.matchAll(/\bt\(\s*'([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_]+)+)'/g)) {
        checked += 1
        if (!exists(match[1]!)) wrong.push(`${file}: ${match[1]}`)
      }
    }
    expect(checked).toBeGreaterThan(100)
    expect(wrong).toEqual([])
  })
})
