import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useConnectionState, useLive, useSession } from './hooks'
import { INFO } from './http/test-server'
import { keys } from './http/keys'
import type { SocketLike } from './realtime'
import { createHttpDataLayer } from './http/layer'
import { DataProvider, useData, useRealtime } from './provider'
import type { IdleHooks } from './idle'
import type { DataLayer } from './repos'

const idle = vi.hoisted(() => ({ hooks: undefined as IdleHooks | undefined }))
vi.mock('./idle', async (importOriginal) => {
  const real = await importOriginal<typeof import('./idle')>()
  return {
    ...real,
    startIdleWatch: (hooks: IdleHooks) => {
      idle.hooks = hooks
      return real.startIdleWatch(hooks)
    },
  }
})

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
      'chat',
      'comments',
      'demo',
      'device',
      'drafts',
      'friends',
      'likes',
      'market',
      'media',
      'notifications',
      'posts',
      'prefs',
      'presence',
      'session',
      'users',
    ])
    expect(send).not.toHaveBeenCalled()
    send.mockRestore()
  })
})

describe('the live socket', () => {
  class FakeSocket implements SocketLike {
    static all: FakeSocket[] = []
    onopen: SocketLike['onopen'] = null
    onmessage: SocketLike['onmessage'] = null
    onclose: SocketLike['onclose'] = null
    onerror: SocketLike['onerror'] = null
    closed: number | undefined
    url: string
    constructor(url: string) {
      this.url = url
      FakeSocket.all.push(this)
    }
    send() {}
    close(code?: number) {
      this.closed = code
    }
  }
  afterEach(() => {
    FakeSocket.all = []
    vi.unstubAllGlobals()
  })

  function setup(layer?: DataLayer) {
    vi.stubGlobal('WebSocket', FakeSocket)
    const queryClient = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={layer}>{children}</DataProvider>
      </QueryClientProvider>
    )
    return { queryClient, wrapper }
  }

  it('does not start before the session is known, and sends nothing', async () => {
    const send = vi.spyOn(globalThis, 'fetch')
    const { wrapper } = setup()
    const { result } = renderHook(() => useConnectionState(), { wrapper })
    expect(result.current).toBe('closed')
    expect(FakeSocket.all).toHaveLength(0)
    expect(send).not.toHaveBeenCalled()
    send.mockRestore()
  })

  it('starts when someone is signed in and stops when they sign out', async () => {
    const { queryClient, wrapper } = setup()
    const { result } = renderHook(() => ({ state: useConnectionState(), live: useLive(), rt: useRealtime() }), { wrapper })
    await act(async () => void queryClient.setQueryData(keys.session, INFO))
    await waitFor(() => expect(FakeSocket.all).toHaveLength(1))
    expect(FakeSocket.all[0]!.url).toMatch(/^wss?:\/\/[^/]+\/api\/ws$/)
    expect(result.current.state).toBe('connecting')
    expect(result.current.live).toBe(false)
    await act(async () => FakeSocket.all[0]!.onopen?.({}))
    expect(result.current.state).toBe('open')
    expect(result.current.live).toBe(true)

    await act(async () => void queryClient.setQueryData(keys.session, null))
    await waitFor(() => expect(FakeSocket.all[0]!.closed).toBe(1000))
    expect(result.current.state).toBe('closed')
    expect(result.current.rt).toBeNull()
  })

  it('starts a new socket for a different person, and closes the old one', async () => {
    const { queryClient, wrapper } = setup()
    renderHook(() => useConnectionState(), { wrapper })
    await act(async () => void queryClient.setQueryData(keys.session, INFO))
    await waitFor(() => expect(FakeSocket.all).toHaveLength(1))
    await act(async () => void queryClient.setQueryData(keys.session, { ...INFO, user: { ...INFO.user, id: 'other' } }))
    await waitFor(() => expect(FakeSocket.all).toHaveLength(2))
    expect(FakeSocket.all[0]!.closed).toBe(1000)
  })

  it('a test layer gets no socket', async () => {
    const queryClient = new QueryClient()
    const layer = createHttpDataLayer({ queryClient })
    vi.stubGlobal('WebSocket', FakeSocket)
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={layer}>{children}</DataProvider>
      </QueryClientProvider>
    )
    renderHook(() => useConnectionState(), { wrapper })
    await act(async () => void queryClient.setQueryData(keys.session, INFO))
    await new Promise((r) => setTimeout(r, 20))
    expect(FakeSocket.all).toHaveLength(0)
  })

  it('code 4001 marks the session stale, reads it from the server and starts a new socket for the same person', async () => {
    const { queryClient, wrapper } = setup()
    const reads: string[] = []
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      reads.push(url.pathname)
      if (url.pathname === '/api/auth/get-session') return Response.json({ user: { id: 'me' } })
      return Response.json({ data: INFO })
    })
    const { result } = renderHook(() => ({ state: useConnectionState(), data: useData(), session: useSession() }), { wrapper })
    await waitFor(() => expect(result.current.session.status).toBe('ready'))
    await waitFor(() => expect(FakeSocket.all).toHaveLength(1))
    const stale = vi.spyOn(result.current.data.session, 'stale' as never)
    reads.length = 0
    await act(async () => FakeSocket.all[0]!.onclose?.({ code: 4001 }))
    expect(stale).toHaveBeenCalledTimes(1)
    // `current()` would have answered from its 30 s cache: it went to the server.
    await waitFor(() => expect(reads).toContain('/api/auth/get-session'))
    await waitFor(() => expect(FakeSocket.all).toHaveLength(2))
    fetchSpy.mockRestore()
    void queryClient
  })

  it('code 4001 with nobody signed in any more does not start another socket', async () => {
    const { queryClient, wrapper } = setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(null))
    const { result } = renderHook(() => ({ state: useConnectionState(), session: useSession() }), { wrapper })
    await act(async () => void queryClient.setQueryData(keys.session, INFO))
    await waitFor(() => expect(FakeSocket.all).toHaveLength(1))
    await act(async () => FakeSocket.all[0]!.onclose?.({ code: 4001 }))
    await waitFor(() => expect(result.current.state).toBe('closed'))
    await new Promise((r) => setTimeout(r, 30))
    expect(FakeSocket.all).toHaveLength(1)
    fetchSpy.mockRestore()
  })
})

describe('the idle sign-out (AU.1)', () => {
  const setup = () => {
    idle.hooks = undefined
    const queryClient = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <DataProvider>{children}</DataProvider>
      </QueryClientProvider>
    )
    return { queryClient, wrapper }
  }

  it('starts the watch while someone is signed in, wired to the real session: expire drops it here, signOut asks the server', async () => {
    const calls: string[] = []
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      calls.push(`${init?.method ?? 'GET'} ${new URL(String(input), 'http://localhost').pathname}`)
      return Response.json({ success: true })
    })
    try {
      const { queryClient, wrapper } = setup()
      renderHook(() => useConnectionState(), { wrapper })
      expect(idle.hooks).toBeUndefined()
      await act(async () => void queryClient.setQueryData(keys.session, INFO))
      await waitFor(() => expect(idle.hooks).toBeDefined())

      await act(async () => idle.hooks!.expire())
      expect(queryClient.getQueryData(keys.session)).toBeNull()
      expect(calls).not.toContain('POST /api/auth/sign-out')

      await act(async () => void queryClient.setQueryData(keys.session, INFO))
      await act(() => idle.hooks!.signOut())
      expect(calls).toContain('POST /api/auth/sign-out')
      expect(queryClient.getQueryData(keys.session)).toBeNull()
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
