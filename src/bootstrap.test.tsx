import type { ComponentType } from 'react'
import { initReactI18next } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PageHeader } from '@/components/PageHeader'

const initI18n = vi.fn<(lang: string) => Promise<void>>()
/** When set, the mocked App renders this instead of the stub. */
const real = vi.hoisted(() => ({ App: null as ComponentType | null }))

vi.mock('./i18n', () => ({ initI18n: (lang: string) => initI18n(lang), initialLanguage: () => 'he' }))
vi.mock('./App.tsx', () => ({
  default: () => {
    const Real = real.App
    return Real ? <Real /> : <p>app rendered</p>
  },
}))

import { bootstrap } from './bootstrap'

describe('bootstrap', () => {
  let container: HTMLElement
  let consoleError: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    initI18n.mockReset()
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    container = document.createElement('div')
    document.body.append(container)
  })
  afterEach(() => {
    real.App = null
    consoleError.mockRestore()
    container.remove()
  })

  it('renders the app in the initial language when init succeeds', async () => {
    initI18n.mockResolvedValue(undefined)
    await bootstrap(container)
    expect(initI18n).toHaveBeenCalledExactlyOnceWith('he')
    expect(consoleError).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(container).toHaveTextContent('app rendered'))
  })

  it('logs and still renders, retrying in English, when init rejects', async () => {
    initI18n.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined)
    await bootstrap(container)
    expect(initI18n.mock.calls.map((c) => c[0])).toEqual(['he', 'en'])
    expect(consoleError).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(container).toHaveTextContent('app rendered'))
  })

  it('still renders when the English retry fails too, without an unhandled rejection', async () => {
    initI18n.mockRejectedValue(new Error('boom'))
    await expect(bootstrap(container)).resolves.toBeUndefined()
    expect(consoleError).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(container).toHaveTextContent('app rendered'))
  })

  it('renders a real component that uses useTranslation even when i18n init failed twice', async () => {
    // The real i18n module, with init failing after the React binding was attached (so useTranslation
    // sees an i18n instance that never finished initializing). react-i18next suspends in that state
    // unless useSuspense is false, and the app has no top-level <Suspense>, so the page would stay blank.
    const { i18n, initI18n: realInit } = await vi.importActual<typeof import('./i18n')>('./i18n')
    const init = vi.spyOn(i18n, 'init').mockImplementation((async () => {
      initReactI18next.init(i18n)
      throw new Error('boom')
    }) as unknown as typeof i18n.init)
    initI18n.mockImplementation((lang) => realInit(lang as 'en' | 'he'))
    real.App = () => <PageHeader title="Hello" />
    try {
      await bootstrap(container)
      expect(init).toHaveBeenCalledTimes(2)
      expect(consoleError).toHaveBeenCalledTimes(2)
      // The component rendered (not a blank page). Its t() output is untranslated: an uninitialized
      // i18n returns an empty string, so only the heading passed in as a prop has text.
      await vi.waitFor(() => expect(container.querySelector('h1')).toHaveTextContent('Hello'))
      expect(container.querySelector('p')).toBeInTheDocument()
    } finally {
      init.mockRestore()
    }
  })
})
