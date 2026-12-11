import { render, screen, waitFor } from '@testing-library/react'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { PATHS, data, server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import { Providers } from '../providers'
import { TopBar } from './TopBar'

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
afterEach(() => server.resetHandlers())

it("shows the signed-in person's initials and the unread alerts", async () => {
  // The badge needs three answers in a row (session, me, then the unread count). Under load that chain alone took more
  // than findBy's 1 s, so the test first waits for the count to be asked for, then gives the render the usual 1 s.
  let asked = false
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.unread}`, () => {
      asked = true
      return data({ count: 4 })
    }),
  )
  render(
    <Providers>
      <RouterProvider router={createMemoryRouter([{ path: '/', element: <TopBar /> }])} />
    </Providers>,
  )
  await vi.waitFor(() => expect(asked).toBe(true), { timeout: 4000 })
  expect(await screen.findByRole('link', { name: 'Alerts, 4 unread alerts' })).toBeInTheDocument()
  // ME is "Maya".
  await waitFor(() => expect(screen.getByRole('button', { name: 'Profile' })).toHaveTextContent('M'))
  // The 4 s wait plus the 1 s findBy must not meet the 5 s default test timeout.
}, 10_000)
