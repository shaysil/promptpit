import { render, screen, waitFor } from '@testing-library/react'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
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
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.unread}`, () => data({ count: 4 })),
  )
  render(
    <Providers>
      <RouterProvider router={createMemoryRouter([{ path: '/', element: <TopBar /> }])} />
    </Providers>,
  )
  expect(await screen.findByRole('link', { name: 'Alerts, 4 unread alerts' })).toBeInTheDocument()
  // ME is "Maya".
  await waitFor(() => expect(screen.getByRole('button', { name: 'Profile' })).toHaveTextContent('M'))
})
