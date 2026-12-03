// Fresh module registry: the first init in this file fails.
import { describe, expect, it, vi } from 'vitest'
import { initReactI18next } from 'react-i18next'
import { i18n, initI18n } from './index'

describe('initI18n failure', () => {
  it('does not cache a failed init: the next call retries', async () => {
    const init = vi.spyOn(i18n, 'init').mockRejectedValueOnce(new Error('boom'))
    await expect(initI18n('en')).rejects.toThrow('boom')
    await initI18n('he')
    expect(init).toHaveBeenCalledTimes(2)
    expect(i18n.language).toBe('he')
    expect(document.documentElement.dir).toBe('rtl')
  })

  it('registers the react-i18next plugin once, even after a failed init and a retry', () => {
    const registrations = i18n.modules.external.filter((m) => m === initReactI18next)
    expect(registrations).toHaveLength(1)
  })
})
