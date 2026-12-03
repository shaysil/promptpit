import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readUiPrefs, subscribeUiPrefs, writeUiPrefs } from './ui-prefs'

const DEFAULTS = { theme: 'system', visits: 0, iosSheetDismissed: false, installBannerDismissed: false }

describe('ui-prefs', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('returns defaults when nothing is stored', () => {
    expect(readUiPrefs()).toEqual(DEFAULTS)
  })

  it('returns defaults when pp.ui holds corrupt JSON', () => {
    localStorage.setItem('pp.ui', '{oops')
    expect(readUiPrefs()).toEqual(DEFAULTS)
  })

  it('returns defaults when pp.ui is not an object', () => {
    localStorage.setItem('pp.ui', '42')
    expect(readUiPrefs()).toEqual(DEFAULTS)
  })

  it('ignores invalid field values and keeps valid ones', () => {
    localStorage.setItem(
      'pp.ui',
      JSON.stringify({ theme: 'neon', language: 'fr', visits: -3, iosSheetDismissed: true }),
    )
    expect(readUiPrefs()).toEqual({ ...DEFAULTS, iosSheetDismissed: true })
  })

  it('merges a patch, persists it and returns the result', () => {
    const next = writeUiPrefs({ theme: 'dark', language: 'he' })
    expect(next).toEqual({ ...DEFAULTS, theme: 'dark', language: 'he' })
    expect(JSON.parse(localStorage.getItem('pp.ui')!)).toEqual(next)
    expect(readUiPrefs()).toEqual(next)
    expect(writeUiPrefs({ visits: 2 })).toEqual({ ...next, visits: 2 })
  })

  it('does not throw when localStorage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(readUiPrefs()).toEqual(DEFAULTS)
    expect(writeUiPrefs({ theme: 'light' })).toEqual({ ...DEFAULTS, theme: 'light' })
  })

  describe('subscribeUiPrefs', () => {
    const fire = (key: string | null) => window.dispatchEvent(new StorageEvent('storage', { key }))

    it('calls back for the pp.ui key and for a null key (storage cleared), not for other keys', () => {
      const cb = vi.fn()
      const off = subscribeUiPrefs(cb)
      fire('other')
      expect(cb).not.toHaveBeenCalled()
      fire('pp.ui')
      fire(null)
      expect(cb).toHaveBeenCalledTimes(2)
      off()
    })

    it('stops calling back after unsubscribe', () => {
      const cb = vi.fn()
      subscribeUiPrefs(cb)()
      fire('pp.ui')
      expect(cb).not.toHaveBeenCalled()
    })
  })
})
