import { useEffect } from 'react'
import { act, render, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createBrowserRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DataProvider, type DataLayer } from '@/data'
import { initI18n } from '@/i18n'
import { OverlayHost } from './OverlayHost'
import { overlayRegistry } from './overlay-registry'
import { parseOverlay, useOverlay, withoutOverlay, type OverlayState } from './overlay'

beforeAll(async () => {
  await initI18n('en')
  // Warm the lazy compose chunk so the compose test doesn't pay its cold transform inside the timeout.
  await import('@/features/composer/ComposerDialog')
})

type OverlayApi = ReturnType<typeof useOverlay>
const holder: { current: OverlayApi } = { current: null as unknown as OverlayApi }
/** The latest useOverlay() result, captured by <Probe>. */
const api = new Proxy({} as OverlayApi, {
  get: (_t, key) => holder.current[key as keyof OverlayApi],
})

function Probe() {
  const value = useOverlay()
  useEffect(() => {
    holder.current = value
  })
  return (
    <>
      <output data-testid="view">{value.overlay?.view ?? 'none'}</output>
      <Outlet />
    </>
  )
}

async function mount(url: string) {
  window.history.replaceState(null, '', url)
  const router = createBrowserRouter([{ path: '*', element: <Probe /> }])
  const utils = render(<RouterProvider router={router} />)
  await waitFor(() => expect(holder.current).not.toBeNull())
  return { router, ...utils }
}

afterEach(() => {
  holder.current = null as unknown as OverlayApi
  window.history.replaceState(null, '', '/')
})

describe('useOverlay', () => {
  it('open() pushes view and post into the search params', async () => {
    const { router } = await mount('/')
    const before = window.history.length
    act(() => api.open({ view: 'code', postId: 'p1' }))
    // router.state updates before React re-renders; wait for the hook's output, not just the router.
    await waitFor(() => expect(api.overlay).toEqual({ view: 'code', postId: 'p1' }))
    expect(router.state.location.search).toBe('?view=code&post=p1')
    expect(window.history.length).toBe(before + 1)
  })

  it('serializes type, path and index', async () => {
    const { router } = await mount('/')
    act(() => api.open({ view: 'code', postId: 'p2', type: 'image', path: 'src/a b.ts', index: 2 }))
    await waitFor(() => expect(api.overlay?.view).toBe('code'))
    const params = new URLSearchParams(router.state.location.search)
    expect(params.get('post')).toBe('p2')
    expect(params.get('type')).toBe('image')
    expect(params.get('path')).toBe('src/a b.ts')
    expect(params.get('i')).toBe('2')
    expect(api.overlay).toEqual({ view: 'code', postId: 'p2', type: 'image', path: 'src/a b.ts', index: 2 })
  })

  it('opens the image viewer at an image: ?view=image&post=<id>&i=<n> (IM.16)', async () => {
    const { router } = await mount('/p/p1')
    act(() => api.open({ view: 'image', postId: 'p1', index: 2 }))
    await waitFor(() => expect(api.overlay).toEqual({ view: 'image', postId: 'p1', index: 2 }))
    expect(router.state.location.search).toBe('?view=image&post=p1&i=2')
  })

  it('opens the image viewer on a chat message: ?view=image&msg=<id>&i=<n> (RC.15)', async () => {
    const { router } = await mount('/messages/c1')
    act(() => api.open({ view: 'image', messageId: 'm9', index: 1 }))
    await waitFor(() => expect(api.overlay).toEqual({ view: 'image', messageId: 'm9', index: 1 }))
    expect(router.state.location.search).toBe('?view=image&msg=m9&i=1')
    expect(withoutOverlay(router.state.location.search).toString()).toBe('')
  })

  it('carries the conversation of a chat window of the dock: ?view=image&msg=<id>&conv=<id> (RC.19)', async () => {
    const { router } = await mount('/people')
    act(() => api.open({ view: 'image', messageId: 'm9', conversationId: 'c1', index: 0 }))
    await waitFor(() => expect(api.overlay).toEqual({ view: 'image', messageId: 'm9', conversationId: 'c1', index: 0 }))
    expect(router.state.location.search).toBe('?view=image&msg=m9&conv=c1&i=0')
    expect(withoutOverlay(router.state.location.search).toString()).toBe('')
  })

  it('opens the share picker: ?view=share&post=<id> (RC.18)', async () => {
    const { router } = await mount('/p/p1')
    act(() => api.open({ view: 'share', postId: 'p1' }))
    await waitFor(() => expect(api.overlay).toEqual({ view: 'share', postId: 'p1' }))
    expect(router.state.location.search).toBe('?view=share&post=p1')
    expect(overlayRegistry.share).toBeDefined()
  })

  it('keeps unrelated search params when opening and closing', async () => {
    const { router } = await mount('/?tab=friends')
    act(() => api.open({ view: 'likers', postId: 'p1' }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=friends&view=likers&post=p1'))
    act(() => api.close())
    await waitFor(() => expect(router.state.location.search).toBe('?tab=friends'))
  })

  it('close() after open() goes back to no params', async () => {
    const { router } = await mount('/')
    act(() => api.open({ view: 'code', postId: 'p1' }))
    await waitFor(() => expect(api.overlay).not.toBeNull())
    act(() => api.close())
    await waitFor(() => expect(api.overlay).toBeNull())
    expect(router.state.location.search).toBe('')
    expect(router.state.historyAction).toBe('POP') // went back; did not push or replace
  })

  it('close() twice in a row goes back once (double Escape, double click)', async () => {
    const { router } = await mount('/people')
    act(() => api.open({ view: 'code', postId: 'p1' }))
    await waitFor(() => expect(api.overlay).not.toBeNull())
    const back = vi.spyOn(router, 'navigate')
    act(() => {
      api.close()
      api.close()
    })
    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(back.mock.calls.filter(([to]) => (to as unknown) === -1)).toHaveLength(1)
    expect(router.state.location.pathname).toBe('/people')
  })

  it('can close again after Forward returns to the overlay entry', async () => {
    const { router } = await mount('/')
    act(() => api.open({ view: 'code', postId: 'p1' }))
    await waitFor(() => expect(api.overlay).not.toBeNull())
    act(() => api.close())
    await waitFor(() => expect(api.overlay).toBeNull())
    act(() => window.history.forward())
    await waitFor(() => expect(api.overlay).not.toBeNull())
    act(() => api.close())
    await waitFor(() => expect(router.state.location.search).toBe(''))
  })

  it('a direct load with params, then close(), replaces instead of leaving the app', async () => {
    const { router } = await mount('/?view=code&post=p1')
    expect(api.overlay).toEqual({ view: 'code', postId: 'p1' })
    const before = window.history.length
    act(() => api.close())
    await waitFor(() => expect(api.overlay).toBeNull())
    expect(router.state.location.search).toBe('')
    expect(window.history.length).toBe(before)
    expect(router.state.historyAction).toBe('REPLACE')
    // Closing must not jump the page to the top. Checked here because e2e can't: an open dialog locks page scroll.
    expect(router.state.preventScrollReset).toBe(true)
  })

  it('ignores unknown views', async () => {
    await mount('/?view=nope')
    expect(api.overlay).toBeNull()
  })
})

describe('withoutOverlay', () => {
  it('keeps type, path and the rest when no overlay is open', () => {
    expect(withoutOverlay('?type=image&path=a.ts').toString()).toBe('type=image&path=a.ts')
    expect(parseOverlay('?type=image')).toBeNull()
  })

  it('removes every overlay param when one is open', () => {
    expect(withoutOverlay('?tab=x&view=code&post=p&type=image&path=a&i=2').toString()).toBe('tab=x')
  })
})

describe('OverlayHost', () => {
  it('renders the registered component for the open overlay and closes through onClose', async () => {
    const Original = overlayRegistry.likers
    overlayRegistry.likers = ({ overlay, onClose }: { overlay: OverlayState; onClose(): void }) => (
      <button type="button" onClick={onClose}>
        likers of {overlay.postId}
      </button>
    )
    try {
      window.history.replaceState(null, '', '/')
      const router = createBrowserRouter([
        {
          path: '*',
          element: (
            <>
              <Probe />
              <OverlayHost />
            </>
          ),
        },
      ])
      const { findByRole, queryByRole } = render(<RouterProvider router={router} />)
      await waitFor(() => expect(holder.current).not.toBeNull())
      act(() => api.open({ view: 'likers', postId: 'p9' }))
      const button = await findByRole('button', { name: 'likers of p9' })
      act(() => button.click())
      await waitFor(() => expect(queryByRole('button', { name: 'likers of p9' })).toBeNull())
    } finally {
      if (Original) overlayRegistry.likers = Original
      else delete overlayRegistry.likers
    }
  })

  it('renders the composer dialog', async () => {
    window.history.replaceState(null, '', '/?view=compose')
    const router = createBrowserRouter([{ path: '*', element: <OverlayHost /> }])
    // The composer reads the session and the used models; nobody is signed in here.
    const layer = { session: { current: async () => null, subscribe: () => () => {} }, posts: { usedModels: async () => [] } } as unknown as DataLayer
    const { findByRole } = render(
      <QueryClientProvider client={new QueryClient()}>
        <DataProvider layer={layer}>
          <RouterProvider router={router} />
        </DataProvider>
      </QueryClientProvider>,
    )
    expect(await findByRole('dialog', { name: 'New post' })).toBeInTheDocument()
  })
})
