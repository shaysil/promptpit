// The strings of the lazy screens of the code market and the composer's Code and listing parts (`market.en.json`,
// `market.he.json`). They are NOT in `en.json`, which is bundled in the entry (the 225 KB budget, SPEC §10.2). They merge
// into the same `translation` namespace, so `t('composer.listing.title')` works as for any key; the lazy module that shows
// them awaits `ensureMarketStrings()` before it renders. A string used by the feed, the shell or the nav stays in `en.json`.
import i18n from 'i18next'
import { detectLanguage, type Lang } from './index'

const loaders: Record<Lang, () => Promise<{ default: object }>> = {
  en: () => import('./market.en.json'),
  he: () => import('./market.he.json'),
}

const loaded = new Map<Lang, Promise<void>>()
let watching = false

function load(lang: Lang): Promise<void> {
  let pending = loaded.get(lang)
  if (!pending) {
    pending = loaders[lang]().then((module) => {
      i18n.addResourceBundle(lang, 'translation', module.default, true, false)
    })
    // A failed load is not cached, so the next call tries again.
    pending.catch(() => loaded.delete(lang))
    loaded.set(lang, pending)
  }
  return pending
}

/** Loads the market strings of the current language (and English, the fallback). Safe to call many times. */
export async function ensureMarketStrings(): Promise<void> {
  if (!watching) {
    watching = true
    // A language chosen later gets its strings too, so a screen that stays mounted never shows a key.
    i18n.on('languageChanged', (lng: string) => void load(detectLanguage([lng])).then(() => i18n.emit('loaded')))
  }
  await Promise.all([load('en'), load(detectLanguage([i18n.language]))])
}
