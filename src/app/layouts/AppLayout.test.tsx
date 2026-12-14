// The signed-in shell mounts the install offers of SPEC §6.13 (PLAN M9.3): the banner and the iOS sheet, and the
// app start is counted once. The offers themselves are tested in src/features/pwa/install.test.tsx.
import { onlineManager } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { CHAT_ROUTES } from '@shared/chat-api.ts'
import { useData } from '@/data'
import { PATHS, data, server, sessionHandlers } from '@/data/http/test-server'
import { readUiPrefs, writeUiPrefs } from '@/data/ui-prefs'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { resetVisitCount } from '@/features/pwa/visits'
import { Providers } from '../providers'
import { AppLayout } from './AppLayout'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'

beforeAll(async () => {
  // The sheet's code loads on demand and reads `navigator.platform`: load it before a test stubs the navigator.
  await import('@/features/pwa/IosInstallSheetView')
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  localStorage.clear()
  resetVisitCount()
  server.use(...sessionHandlers(), http.get(`*${PATHS.unread}`, () => data({ count: 0 })))
})
afterEach(() => {
  server.resetHandlers()
  vi.unstubAllGlobals()
})

it('mounts the install banner and the iOS install sheet, and counts the visit once', async () => {
  // The second start, in Safari on an iPhone, with an install offer from the browser.
  writeUiPrefs({ visits: 1 })
  vi.stubGlobal('navigator', Object.create(navigator, { userAgent: { value: IPHONE }, maxTouchPoints: { value: 5 } }))
  const router = createMemoryRouter([
    {
      path: '/',
      element: <AppLayout />,
      children: [
        { index: true, element: <p>Home</p> },
        { path: 'next', element: <p>Next</p> },
      ],
    },
  ])
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )

  expect(await screen.findByRole('dialog', { name: en.pwa.install.title })).toBeInTheDocument()
  act(() => {
    window.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: vi.fn(async () => {}),
        userChoice: Promise.resolve({ outcome: 'accepted' }),
      }),
    )
  })
  // `hidden`: the open sheet is modal, so the banner behind it is out of the accessibility tree.
  expect(await screen.findByRole('complementary', { name: en.pwa.install.bannerLabel, hidden: true })).toBeInTheDocument()

  // Moving between pages does not count another start.
  await act(() => router.navigate('/next'))
  expect(await screen.findByText('Next')).toBeInTheDocument()
  expect(readUiPrefs().visits).toBe(2)
})

it('warns before the tab closes while a chat message waits to be sent, on every screen (RC-spec §8)', async () => {
  let posted = 0
  server.use(
    http.post(`*${CHAT_ROUTES.messages('c1')}`, async ({ request }) => {
      posted += 1
      const body = (await request.json()) as { clientId: string }
      return data({ id: 'm1', conversationId: 'c1', authorId: 'me', clientId: body.clientId, body: 'hi', images: [], createdAt: new Date().toISOString() }, 201)
    }),
  )
  function Sender() {
    const { chat } = useData()
    return <button onClick={() => void chat.send({ conversationId: 'c1' }, { body: 'hi' }).catch(() => undefined)}>send</button>
  }
  const router = createMemoryRouter([
    {
      path: '/',
      element: <AppLayout />,
      children: [
        { index: true, element: <Sender /> },
        { path: 'next', element: <p>Next</p> },
      ],
    },
  ])
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
  const unload = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  try {
    const send = await screen.findByRole('button', { name: 'send' })
    expect(unload()).toBe(false)
    act(() => onlineManager.setOnline(false))
    await userEvent.click(send)
    await waitFor(() => expect(unload()).toBe(true))
    // The screen that sent it is gone; the warning stays.
    await act(() => router.navigate('/next'))
    expect(await screen.findByText('Next')).toBeInTheDocument()
    expect(unload()).toBe(true)
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(posted).toBe(1))
    await waitFor(() => expect(unload()).toBe(false))
  } finally {
    onlineManager.setOnline(true)
  }
})
