// i18next setup (SPEC §9). Resources are bundled statically; there is no HTTP backend.
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { readUiPrefs, writeUiPrefs, type Lang } from '@/data/ui-prefs'
import en from './en.json'
import he from './he.json'

export type { Lang }

/** First browser language starting with "he" (or the legacy "iw") wins; anything else is English. */
export function detectLanguage(langs: readonly string[]): Lang {
  for (const l of langs) {
    const tag = l.trim().toLowerCase()
    if (/^(he|iw)([-_]|$)/.test(tag)) return 'he'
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

/** Initializes i18next and the <html lang dir> attributes. Does not persist the language. */
export async function initI18n(lang: Lang): Promise<void> {
  if (i18n.isInitialized) {
    await i18n.changeLanguage(lang)
  } else {
    await i18n.use(initReactI18next).init({
      resources: { en: { translation: en }, he: { translation: he } },
      lng: lang,
      fallbackLng: 'en',
      interpolation: { escapeValue: false },
    })
  }
  applyDocument(lang)
}

/** Switches language, updates <html lang dir> and remembers the choice on this device. */
export async function setLanguage(lang: Lang): Promise<void> {
  await i18n.changeLanguage(lang)
  applyDocument(lang)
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
