// Typed translation keys: a misspelled t('...') key fails `npm run typecheck`.
import 'i18next'
import type en from './en.json'
import type market from './market.en.json'

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation'
    resources: { translation: typeof en & typeof market }
  }
}
