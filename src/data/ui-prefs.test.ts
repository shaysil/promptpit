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

  describe('dock (RC.19)', () => {
    it('has no dock until one is stored', () => {
      expect(readUiPrefs().dock).toBeUndefined()
    })

    it('stores and reads the open and minimized chats', () => {
      writeUiPrefs({ dock: { open: ['c1', 'to:omar', 'c2'], minimized: ['c1'] } })
      expect(readUiPrefs().dock).toEqual({ open: ['c1', 'to:omar', 'c2'], minimized: ['c1'] })
    })

    it('drops what is not a chat id, repeats, and minimized ids that are not open', () => {
      localStorage.setItem('pp.ui', JSON.stringify({ dock: { open: ['c1', 4, '', 'c1', 'c2'], minimized: ['c9', 'c2', 'c2', null] } }))
      expect(readUiPrefs().dock).toEqual({ open: ['c1', 'c2'], minimized: ['c2'] })
    })

    it('keeps only the newest eight chats', () => {
      const open = Array.from({ length: 12 }, (_, n) => `c${n}`)
      expect(writeUiPrefs({ dock: { open, minimized: [] } }).dock?.open).toEqual(open.slice(4))
    })

    it('keeps the account the dock belongs to', () => {
      writeUiPrefs({ dock: { user: 'u1', open: ['c1'], minimized: [] } })
      expect(readUiPrefs().dock).toEqual({ user: 'u1', open: ['c1'], minimized: [] })
      localStorage.setItem('pp.ui', JSON.stringify({ dock: { user: 7, open: [], minimized: [] } }))
      expect(readUiPrefs().dock).toEqual({ open: [], minimized: [] })
    })

    it('ignores a dock that is not an object with an open list', () => {
      for (const dock of [null, 5, 'x', [], {}, { open: 'c1' }]) {
        localStorage.setItem('pp.ui', JSON.stringify({ dock }))
        expect(readUiPrefs().dock).toBeUndefined()
      }
    })
  })
})
