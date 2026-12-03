import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const initI18n = vi.fn<(lang: string) => Promise<void>>()

vi.mock('./i18n', () => ({ initI18n: (lang: string) => initI18n(lang), initialLanguage: () => 'he' }))
vi.mock('./App.tsx', () => ({ default: () => <p>app rendered</p> }))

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
})
