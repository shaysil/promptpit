// i18next setup (SPEC §9). There is no HTTP backend. English is bundled with the app: it is the fallback language and the
// default. Hebrew is its own chunk, loaded by the small backend below when Hebrew is the language, so a person who reads
// English does not download it (SPEC §10.2).
import i18n, { type BackendModule } from 'i18next'
import { initReactI18next, setDefaults } from 'react-i18next'
import { readUiPrefs, writeUiPrefs, type Lang } from '@/data/ui-prefs'
import en from './en.json'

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

/** Loads the Hebrew strings on demand (i18next asks for a language that `resources` does not hold). */
const hebrewBackend: BackendModule = {
  type: 'backend',
  init() {},
  read(language, _namespace, callback) {
    if (language !== 'he') return callback(null, {})
    import('./he.json').then(
      (module) => callback(null, module.default),
      // `true`: i18next tries the load again.
      (error: unknown) => callback(error instanceof Error ? error : new Error('he.json failed to load'), true),
    )
  },
}

// Register the React binding once per i18n instance, outside the retryable init, so a failed init
// that is retried (or an HMR reload of this module) never adds it twice.
if (!i18n.modules.external.includes(initReactI18next)) i18n.use(initReactI18next)
if (!i18n.modules.backend) i18n.use(hebrewBackend)

// The app has no top-level <Suspense>. With react-i18next's default (useSuspense: true) a component
// that calls useTranslation after a failed init throws a promise and the page stays blank. Set it
// here at module load too, so it holds even if init never completes (init options are not applied then).
setDefaults({ useSuspense: false })

let initPromise: Promise<unknown> | undefined

const LISTENER_KEY = Symbol.for('promptpit.i18n.languageChanged')

/** Keeps <html lang dir> in sync on any changeLanguage. Registered once per i18n instance (survives HMR reloads of this module). */
function syncDocumentOnLanguageChange(): void {
  const holder = i18n as unknown as Record<symbol, ((l: string) => void) | undefined>
  const previous = holder[LISTENER_KEY]
  if (previous) i18n.off('languageChanged', previous)
  const listener = (l: string) => applyDocument(detectLanguage([l]))
  holder[LISTENER_KEY] = listener
  i18n.on('languageChanged', listener)
}

/**
 * Initializes i18next and the <html lang dir> attributes. Does not persist the language.
 * The first call runs init; later calls (even concurrent ones) wait for it, then switch language.
 * A failed init is not cached, so a later call can retry.
 */
export async function initI18n(lang: Lang): Promise<void> {
  if (!initPromise) {
    syncDocumentOnLanguageChange()
    // init(lng) triggers languageChanged, which applies <html lang dir>.
    initPromise = i18n
      .init({
        resources: { en: { translation: en } },
        partialBundledLanguages: true,
        supportedLngs: ['en', 'he'],
        lng: lang,
        fallbackLng: 'en',
        interpolation: { escapeValue: false },
        react: { useSuspense: false },
      })
      .catch((e: unknown) => {
        initPromise = undefined
        throw e
      })
    await initPromise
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
