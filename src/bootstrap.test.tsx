import type { ComponentType } from 'react'
import { screen } from '@testing-library/react'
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

  it('shows the static bilingual fallback when the English retry fails too, without an unhandled rejection', async () => {
    initI18n.mockRejectedValue(new Error('boom'))
    await expect(bootstrap(container)).resolves.toBeUndefined()
    expect(consoleError).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(container.querySelector('h1')).toBeInTheDocument())
    expect(container).not.toHaveTextContent('app rendered')
    const en = container.querySelector('h1 [lang=en]')
    const he = container.querySelector('h1 [lang=he]')
    expect(en).toHaveTextContent('Something went wrong loading PromptPit.')
    expect(en).toHaveAttribute('dir', 'ltr')
    expect(he).toHaveTextContent('משהו השתבש בטעינת PromptPit.')
    expect(he).toHaveAttribute('dir', 'rtl')
  })

  it('the fallback Reload button is labelled in both languages and reloads the page', async () => {
    initI18n.mockRejectedValue(new Error('boom'))
    const reload = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, reload } })
    try {
      await bootstrap(container)
      const button = await vi.waitFor(() => {
        const b = container.querySelector('button')
        expect(b).toBeInTheDocument()
        return b!
      })
      expect(button).toHaveTextContent('Reload')
      expect(button).toHaveTextContent('טעינה מחדש')
      // The accessible name keeps a space on each side of the aria-hidden slash.
      expect(screen.getByRole('button', { name: 'Reload טעינה מחדש' })).toBe(button)
      expect(button.querySelector('[lang=en]')).toHaveTextContent('Reload')
      expect(button.querySelector('[lang=he]')).toHaveTextContent('טעינה מחדש')
      button.click()
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })

  it('renders a real component that uses useTranslation when only the first init failed', async () => {
    // The real i18n module: the first init fails after the React binding was attached, the English retry
    // succeeds. Components using useTranslation must render (no blank page from a suspended tree).
    const { i18n, initI18n: realInit } = await vi.importActual<typeof import('./i18n')>('./i18n')
    const realInitMethod = i18n.init.bind(i18n)
    const init = vi.spyOn(i18n, 'init').mockImplementationOnce((async () => {
      initReactI18next.init(i18n)
      throw new Error('boom')
    }) as unknown as typeof i18n.init)
    init.mockImplementation(realInitMethod)
    initI18n.mockImplementation((lang) => realInit(lang as 'en' | 'he'))
    real.App = () => <PageHeader title="Hello" />
    try {
      await bootstrap(container)
      expect(init).toHaveBeenCalledTimes(2)
      expect(consoleError).toHaveBeenCalledTimes(1)
      await vi.waitFor(() => expect(container.querySelector('h1')).toHaveTextContent('Hello'))
    } finally {
      init.mockRestore()
    }
  })
})
