import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { InitFailureFallback } from './InitFailureFallback.tsx'
import { initI18n, initialLanguage } from './i18n'
import { armFirstContentGate } from './lib/first-content'

/**
 * Starts the app. English is bundled and Hebrew is its own chunk, loaded by init when it is the language, so the
 * first paint is already in the right language. If init fails the app still renders: first retry in English (the
 * fallback language), and if that fails too show a static bilingual fallback with a Reload button
 * rather than leave a blank page or an app whose strings are all empty.
 */
export async function bootstrap(container: HTMLElement): Promise<void> {
  // Code prefetches and the side columns' reads wait for the first feed page (SPEC §10.2).
  armFirstContentGate()
  try {
    await initI18n(initialLanguage())
  } catch (error) {
    console.error('i18n init failed; falling back to English', error)
    try {
      await initI18n('en')
    } catch (retryError) {
      console.error('i18n fallback init failed; rendering the static fallback', retryError)
      createRoot(container).render(
        <StrictMode>
          <InitFailureFallback />
        </StrictMode>,
      )
      return
    }
  }
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
