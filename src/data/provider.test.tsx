import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createHttpDataLayer } from './http/layer'
import { DataProvider, useData } from './provider'
import type { DataLayer } from './repos'

const wrapperFor = (layer?: DataLayer) => {
  const queryClient = new QueryClient()
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>{children}</DataProvider>
    </QueryClientProvider>
  )
}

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
    const layer = createHttpDataLayer({ queryClient: new QueryClient() })
    const { result } = renderHook(() => useData(), { wrapper: wrapperFor(layer) })
    expect(result.current).toBe(layer)
  })

  it('creates the HTTP layer once when none is given, sending nothing', () => {
    const send = vi.spyOn(globalThis, 'fetch')
    const { result, rerender } = renderHook(() => useData(), { wrapper: wrapperFor() })
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
    expect(Object.keys(first).sort()).toEqual([
      'admin',
      'comments',
      'demo',
      'device',
      'drafts',
      'friends',
      'likes',
      'media',
      'notifications',
      'posts',
      'prefs',
      'session',
      'users',
    ])
    expect(send).not.toHaveBeenCalled()
    send.mockRestore()
  })
})
