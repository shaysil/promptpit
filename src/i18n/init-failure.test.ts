// Fresh module registry: the first init in this file fails.
import { describe, expect, it, vi } from 'vitest'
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
})
