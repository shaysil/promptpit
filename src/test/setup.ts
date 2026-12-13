// jsdom setup for the `web` Vitest project (PLAN M0.2).
import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { loadToasts } from '@/lib/toast'

// findBy* and waitFor wait up to 10 s (default 1 s). Each step of a test that renders the whole app (session, shell, lazy
// page, data) costs 0.4 to 1.4 s of CPU in jsdom with six busy processes beside the two workers (measured on settings.test.tsx);
// `npm run check` runs more than that, and a step then went past 3 s. The wait ends when the DOM is right, so passing
// tests are not slower; only a test that is really wrong waits the full time. Below the 15 s test timeout, so the
// Testing Library message still comes first.
configure({ asyncUtilTimeout: 10_000 })

// Sonner loads on the first toast in the app (src/lib/toast.ts). Loaded here, a toast in a test shows at once.
await loadToasts()

afterEach(() => {
  cleanup()
})

// matchMedia: jsdom has none. Default to "no match" (light theme, no reduced motion).
if (!window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

class MockIntersectionObserver implements IntersectionObserver {
  readonly root = null
  readonly rootMargin = '0px'
  readonly thresholds = [0]
  readonly scrollMargin = '0px'
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

class MockResizeObserver implements ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (!('IntersectionObserver' in window)) {
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
}
if (!('ResizeObserver' in window)) {
  vi.stubGlobal('ResizeObserver', MockResizeObserver)
}

// Clipboard (Copy prompt, §6.4.3).
Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: {
    writeText: vi.fn(async () => {}),
    readText: vi.fn(async () => ''),
  },
})

// Web Animations: jsdom has no getAnimations; Base UI (scroll area, dialogs) calls it.
if (typeof Element.prototype.getAnimations !== 'function') {
  Element.prototype.getAnimations = () => []
}

// jsdom logs "Not implemented" for window.scrollTo; React Router's <ScrollRestoration> calls it.
window.scrollTo = (() => {}) as typeof window.scrollTo
