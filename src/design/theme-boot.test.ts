import { beforeEach, describe, expect, it, vi } from 'vitest'
import bootSource from '../../public/theme-boot.js?raw'

function runBoot(stored: string | null, prefersDark: boolean) {
  document.documentElement.classList.remove('dark')
  localStorage.clear()
  if (stored !== null) localStorage.setItem('pp.ui', stored)
  vi.stubGlobal('matchMedia', () => ({ matches: prefersDark }))
  new Function(bootSource)()
  return document.documentElement.classList.contains('dark')
}

describe('public/theme-boot.js', () => {
  beforeEach(() => vi.unstubAllGlobals())

  it('follows the system when nothing is stored', () => {
    expect(runBoot(null, true)).toBe(true)
    expect(runBoot(null, false)).toBe(false)
  })
  it('honors an explicit theme over the system', () => {
    expect(runBoot(JSON.stringify({ theme: 'dark' }), false)).toBe(true)
    expect(runBoot(JSON.stringify({ theme: 'light' }), true)).toBe(false)
    expect(runBoot(JSON.stringify({ theme: 'system' }), true)).toBe(true)
  })
  it('survives corrupt storage', () => {
    expect(runBoot('{nope', true)).toBe(true)
  })
})
