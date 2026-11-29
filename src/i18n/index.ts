// i18next setup (SPEC §9). Resources are bundled statically; there is no HTTP backend.
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { readUiPrefs, writeUiPrefs, type Lang } from '@/data/ui-prefs'
import en from './en.json'
import he from './he.json'

export type { Lang }

/** The first entry that is a supported language wins (he/iw -> Hebrew, en -> English); otherwise English. */
export function detectLanguage(langs: readonly string[]): Lang {
  for (const l of langs) {
    const tag = l.trim().toLowerCase()
    if (/^(he|iw)([-_]|$)/.test(tag)) return 'he'
    if (/^en([-_]|$)/.test(tag)) return 'en'
  }
  return 'en'
}

export function dirFor(lang: Lang): 'ltr' | 'rtl' {
  return lang === 'he' ? 'rtl' : 'ltr'
}

function applyDocument(lang: Lang): void {
  const root = document.documentElement
  root.lang = lang
  root.dir = dirFor(lang)
}

let initPromise: Promise<unknown> | undefined

/**
 * Initializes i18next and the <html lang dir> attributes. Does not persist the language.
 * The first call runs init; later calls (even concurrent ones) wait for it, then switch language.
 */
export async function initI18n(lang: Lang): Promise<void> {
  if (!initPromise) {
    // Registered once so any changeLanguage keeps <html lang dir> in sync.
    i18n.on('languageChanged', (l) => applyDocument(detectLanguage([l])))
    initPromise = i18n.use(initReactI18next).init({
      resources: { en: { translation: en }, he: { translation: he } },
      supportedLngs: ['en', 'he'],
      lng: lang,
      fallbackLng: 'en',
      interpolation: { escapeValue: false },
    })
    await initPromise
    applyDocument(lang)
    return
  }
  await initPromise
  await i18n.changeLanguage(lang)
}

/** Switches language, updates <html lang dir> and remembers the choice on this device. */
export async function setLanguage(lang: Lang): Promise<void> {
  await i18n.changeLanguage(lang)
  writeUiPrefs({ language: lang })
}

/** The language to start with: the saved choice, else the browser's, else English. */
export function initialLanguage(): Lang {
  const saved = readUiPrefs().language
  if (saved) return saved
  if (typeof navigator === 'undefined') return 'en'
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language]
  return detectLanguage(langs.filter(Boolean))
}

export { i18n }
export default i18n
