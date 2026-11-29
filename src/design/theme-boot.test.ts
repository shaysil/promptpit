import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readUiPrefs } from '@/data/ui-prefs'
import { resolveTheme } from './theme'
import bootSource from '../../public/theme-boot.js?raw'

interface Env {
  stored?: string
  storageThrows?: boolean
  noMatchMedia?: boolean
  prefersDark: boolean
}

function setup({ stored, storageThrows, noMatchMedia, prefersDark }: Env) {
  document.documentElement.classList.remove('dark')
  localStorage.clear()
  if (stored !== undefined) localStorage.setItem('pp.ui', stored)
  if (storageThrows) {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
  }
  vi.stubGlobal('matchMedia', noMatchMedia ? undefined : () => ({ matches: prefersDark }))
}

function bootResult(env: Env): boolean {
  setup(env)
  new Function(bootSource)()
  return document.documentElement.classList.contains('dark')
}

function appResult(env: Env): boolean {
  setup(env)
  const systemDark = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
  return resolveTheme(readUiPrefs().theme, systemDark) === 'dark'
}

const stored: Array<[string, string | undefined]> = [
  ['nothing', undefined],
  ['{}', '{}'],
  ['empty string', ''],
  ['{oops', '{oops'],
  ['null', 'null'],
  ['"dark" (a string)', '"dark"'],
  ['5', '5'],
  ['{"theme":"DARK"}', '{"theme":"DARK"}'],
  ['{"theme":"dark"}', '{"theme":"dark"}'],
  ['{"theme":"light"}', '{"theme":"light"}'],
  ['{"theme":"system"}', '{"theme":"system"}'],
]

const cases: Array<[string, Omit<Env, 'prefersDark'>]> = [
  ...stored.map(([name, value]): [string, Omit<Env, 'prefersDark'>] => [`stored ${name}`, { stored: value }]),
  ['localStorage throwing', { storageThrows: true }],
  ['matchMedia missing', { noMatchMedia: true }],
  ['localStorage throwing and matchMedia missing', { storageThrows: true, noMatchMedia: true }],
]

describe('public/theme-boot.js', () => {
  beforeEach(() => vi.unstubAllGlobals())
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  describe.each(cases)('%s', (_name, env) => {
    it.each([true, false])('matches the React theme resolution (prefersDark=%s)', (prefersDark) => {
      const full = { ...env, prefersDark }
      const boot = bootResult(full)
      vi.restoreAllMocks()
      expect(boot).toBe(appResult(full))
    })
  })

  it('follows the system when nothing is stored, and honors explicit themes', () => {
    expect(bootResult({ prefersDark: true })).toBe(true)
    expect(bootResult({ stored: '{"theme":"dark"}', prefersDark: false })).toBe(true)
    expect(bootResult({ stored: '{"theme":"light"}', prefersDark: true })).toBe(false)
  })
})
