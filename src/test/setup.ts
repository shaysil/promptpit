// jsdom setup for the `web` Vitest project (PLAN M0.2).
import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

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

// Object URLs for Blobs (MediaRepo, §8.3).
if (!URL.createObjectURL) {
  let n = 0
  URL.createObjectURL = () => `blob:mock/${++n}`
}
if (!URL.revokeObjectURL) {
  URL.revokeObjectURL = () => {}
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
