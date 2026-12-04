import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { DataError } from './errors'
import { DataProvider, useData } from './provider'
import { PromptPitDB } from './dexie/db'
import { createDexieDataLayer } from './dexie/layer'

describe('useData', () => {
  it('throws a clear error outside the provider', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(() => renderHook(() => useData())).toThrow(/useData must be used inside <DataProvider>/)
    } finally {
      consoleError.mockRestore()
    }
  })

  it('returns the layer passed to the provider', () => {
    const layer = createDexieDataLayer({ db: new PromptPitDB('promptpit-test-provider') })
    const wrapper = ({ children }: { children: ReactNode }) => <DataProvider layer={layer}>{children}</DataProvider>
    const { result } = renderHook(() => useData(), { wrapper })
    expect(result.current).toBe(layer)
  })

  it('creates a default layer, stable across renders, when none is given', () => {
    const wrapper = ({ children }: { children: ReactNode }) => <DataProvider>{children}</DataProvider>
    const { result, rerender } = renderHook(() => useData(), { wrapper })
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
    expect(Object.keys(first).sort()).toEqual(
      ['comments', 'demo', 'drafts', 'friends', 'likes', 'media', 'notifications', 'posts', 'prefs', 'session', 'users'],
    )
  })
})

describe('createDexieDataLayer (stubs until M2.4 to M2.7)', () => {
  it('does not open the database or throw when created', () => {
    expect(() => createDexieDataLayer()).not.toThrow()
  })

  it('stubbed async methods reject with a not_found DataError naming the method', async () => {
    const layer = createDexieDataLayer({ db: new PromptPitDB('promptpit-test-stubs') })
    const err = await layer.posts.get('x').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(DataError)
    expect(err).toMatchObject({ code: 'not_found', message: 'not implemented: posts.get' })
  })

  it('the synchronous session stub throws synchronously', () => {
    const layer = createDexieDataLayer({ db: new PromptPitDB('promptpit-test-stubs2') })
    expect(() => layer.session.getCurrentUserId()).toThrow('not implemented: session.getCurrentUserId')
  })

  it('PrefsRepo.getUi/setUi delegate to ui-prefs', () => {
    localStorage.clear()
    const { prefs } = createDexieDataLayer({ db: new PromptPitDB('promptpit-test-prefs') })
    expect(prefs.getUi().theme).toBe('system')
    expect(prefs.setUi({ theme: 'dark' }).theme).toBe('dark')
    expect(prefs.getUi().theme).toBe('dark')
    localStorage.clear()
  })
})
