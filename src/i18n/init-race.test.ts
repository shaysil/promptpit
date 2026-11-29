// Fresh module registry per test file: this is the first and only init in this file.
import { describe, expect, it, vi } from 'vitest'
import { i18n, initI18n } from './index'

describe('initI18n concurrency', () => {
  it('runs init once; a concurrent second call waits, then applies its language', async () => {
    const init = vi.spyOn(i18n, 'init')
    await Promise.all([initI18n('he'), initI18n('en')])
    expect(init).toHaveBeenCalledTimes(1)
    expect(i18n.language).toBe('en')
    expect(document.documentElement.dir).toBe('ltr')
    expect(document.documentElement.lang).toBe('en')
  })
})
