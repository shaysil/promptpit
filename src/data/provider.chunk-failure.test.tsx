import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useConnectionState } from './hooks'
import { keys } from './http/keys'
import { INFO } from './http/test-server'
import { DataProvider } from './provider'
import type { SocketLike } from './realtime'

// The socket client is a lazy chunk that loads after sign-in (SPEC §10.2). When it cannot load, the live queries poll, and the
// load is tried again when the network is back.
const loads = vi.hoisted(() => ({ count: 0 }))
vi.mock('./realtime', async (importOriginal) => {
  loads.count += 1
  // The first load fails like a dropped connection; the next one gets the real module.
  if (loads.count === 1) throw new TypeError('Failed to fetch dynamically imported module: /assets/realtime.js')
  return importOriginal()
})

class FakeSocket implements SocketLike {
  static all: FakeSocket[] = []
  onopen: SocketLike['onopen'] = null
  onmessage: SocketLike['onmessage'] = null
  onclose: SocketLike['onclose'] = null
  onerror: SocketLike['onerror'] = null
  url: string
  constructor(url: string) {
    this.url = url
    FakeSocket.all.push(this)
  }
  send() {}
  close() {}
}

afterEach(() => {
  FakeSocket.all = []
  vi.unstubAllGlobals()
  onlineManager.setOnline(true)
})

describe('the live socket when its chunk fails to load', () => {
  it('starts when the network comes back', async () => {
    vi.stubGlobal('WebSocket', FakeSocket)
    const queryClient = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <DataProvider>{children}</DataProvider>
      </QueryClientProvider>
    )
    renderHook(() => useConnectionState(), { wrapper })
    onlineManager.setOnline(false)
    await act(async () => void queryClient.setQueryData(keys.session, INFO))
    await waitFor(() => expect(loads.count).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(FakeSocket.all).toHaveLength(0)

    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(FakeSocket.all).toHaveLength(1))
    expect(loads.count).toBe(2)
  })
})
