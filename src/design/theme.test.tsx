import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readUiPrefs } from '@/data/ui-prefs'
import { resolveTheme, ThemeProvider, useTheme } from './theme'

type Listener = (e: { matches: boolean }) => void

function mockMatchMedia(initial: boolean) {
  let matches = initial
  const listeners = new Set<Listener>()
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        get matches() {
          return matches
        },
        media: query,
        onchange: null,
        addEventListener: (_: string, l: Listener) => listeners.add(l),
        removeEventListener: (_: string, l: Listener) => listeners.delete(l),
        addListener: (l: Listener) => listeners.add(l),
        removeListener: (l: Listener) => listeners.delete(l),
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  )
  return {
    set(next: boolean) {
      matches = next
      listeners.forEach((l) => l({ matches: next }))
    },
    listenerCount: () => listeners.size,
  }
}

const wrapper = ({ children }: { children: ReactNode }) => <ThemeProvider>{children}</ThemeProvider>
const isDark = () => document.documentElement.classList.contains('dark')

describe('resolveTheme', () => {
  it('follows the system when pref is system', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })
  it('ignores the system for explicit prefs', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
})

describe('ThemeProvider', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.classList.remove('dark')
    vi.unstubAllGlobals()
  })

  it('setPref("dark") adds the dark class and persists it', () => {
    mockMatchMedia(false)
    const { result } = renderHook(() => useTheme(), { wrapper })
    expect(result.current).toMatchObject({ pref: 'system', resolved: 'light' })
    expect(isDark()).toBe(false)
    act(() => result.current.setPref('dark'))
    expect(isDark()).toBe(true)
    expect(result.current).toMatchObject({ pref: 'dark', resolved: 'dark' })
    expect(readUiPrefs().theme).toBe('dark')
  })

  it('setPref("light") removes the dark class', () => {
    mockMatchMedia(true)
    const { result } = renderHook(() => useTheme(), { wrapper })
    expect(isDark()).toBe(true)
    act(() => result.current.setPref('light'))
    expect(isDark()).toBe(false)
    expect(readUiPrefs().theme).toBe('light')
  })

  it('with pref system, a matchMedia change flips the class', () => {
    const mm = mockMatchMedia(false)
    const { result } = renderHook(() => useTheme(), { wrapper })
    expect(isDark()).toBe(false)
    act(() => mm.set(true))
    expect(isDark()).toBe(true)
    expect(result.current.resolved).toBe('dark')
    act(() => mm.set(false))
    expect(isDark()).toBe(false)
  })

  it('ignores matchMedia changes when the pref is explicit', () => {
    const mm = mockMatchMedia(false)
    localStorage.setItem('pp.ui', JSON.stringify({ theme: 'light' }))
    renderHook(() => useTheme(), { wrapper })
    act(() => mm.set(true))
    expect(isDark()).toBe(false)
  })

  it('starts from the stored pref and removes its listener on unmount', () => {
    const mm = mockMatchMedia(false)
    localStorage.setItem('pp.ui', JSON.stringify({ theme: 'dark' }))
    const { unmount } = renderHook(() => useTheme(), { wrapper })
    expect(isDark()).toBe(true)
    unmount()
    expect(mm.listenerCount()).toBe(0)
  })

  it("applies another tab's theme change from a storage event on pp.ui", () => {
    mockMatchMedia(false)
    const { result } = renderHook(() => useTheme(), { wrapper })
    expect(isDark()).toBe(false)
    act(() => {
      localStorage.setItem('pp.ui', JSON.stringify({ theme: 'dark' }))
      window.dispatchEvent(new StorageEvent('storage', { key: 'pp.ui' }))
    })
    expect(result.current).toMatchObject({ pref: 'dark', resolved: 'dark' })
    expect(isDark()).toBe(true)
    act(() => {
      localStorage.setItem('pp.ui', JSON.stringify({ theme: 'light' }))
      window.dispatchEvent(new StorageEvent('storage', { key: 'pp.ui' }))
    })
    expect(result.current.pref).toBe('light')
    expect(isDark()).toBe(false)
  })

  it('falls back to system when storage is cleared (storage event with a null key)', () => {
    mockMatchMedia(false)
    localStorage.setItem('pp.ui', JSON.stringify({ theme: 'dark' }))
    const { result } = renderHook(() => useTheme(), { wrapper })
    expect(result.current.pref).toBe('dark')
    act(() => {
      localStorage.clear()
      window.dispatchEvent(new StorageEvent('storage', { key: null }))
    })
    expect(result.current).toMatchObject({ pref: 'system', resolved: 'light' })
    expect(isDark()).toBe(false)
  })

  it('ignores storage events for other keys', () => {
    mockMatchMedia(false)
    const { result } = renderHook(() => useTheme(), { wrapper })
    act(() => {
      localStorage.setItem('pp.ui', JSON.stringify({ theme: 'dark' }))
      window.dispatchEvent(new StorageEvent('storage', { key: 'other' }))
    })
    expect(result.current.pref).toBe('system')
    expect(isDark()).toBe(false)
  })

  it('removes the storage listener on unmount', () => {
    mockMatchMedia(false)
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = renderHook(() => useTheme(), { wrapper })
    const added = add.mock.calls.filter(([type]) => type === 'storage')
    expect(added).toHaveLength(1)
    unmount()
    expect(remove.mock.calls.filter(([type]) => type === 'storage').map((c) => c[1])).toEqual([added[0][1]])
    add.mockRestore()
    remove.mockRestore()
  })

  it('works from a component', async () => {
    mockMatchMedia(false)
    function Toggle() {
      const { resolved, setPref } = useTheme()
      return <button onClick={() => setPref('dark')}>{resolved}</button>
    }
    render(<Toggle />, { wrapper })
    await userEvent.click(screen.getByRole('button', { name: 'light' }))
    expect(screen.getByRole('button', { name: 'dark' })).toBeInTheDocument()
  })
})
