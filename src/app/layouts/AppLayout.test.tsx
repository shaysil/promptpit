// The signed-in shell mounts the install offers of SPEC §6.13 (PLAN M9.3): the banner and the iOS sheet, and the
// app start is counted once. The offers themselves are tested in src/features/pwa/install.test.tsx.
import { act, render, screen } from '@testing-library/react'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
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
